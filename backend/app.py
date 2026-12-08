"""Stash: HTTP API, live job events (SSE) and the built web app."""

import asyncio
import hmac
import json
import os
import subprocess
import sys
import threading
import re
import shutil
import time
import urllib.request
from pathlib import Path

import uvicorn
import yt_dlp
from fastapi import FastAPI, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

import jellyfin
import store
import subsync
import worker

WEB = Path(__file__).parent.parent / "web" / "dist"
app = FastAPI()
clients = set()
loop = None


def broadcast(job_id):
    job = store.get_job(job_id)
    for client in list(clients):
        loop.call_soon_threadsafe(client.put_nowait, job)


@app.on_event("startup")
async def startup():
    global loop
    loop = asyncio.get_running_loop()
    worker.notify = broadcast
    worker.start()
    threading.Thread(target=fill_durations, daemon=True).start()


def fill_durations():
    """Files saved before durations were recorded get theirs from ffprobe, once."""
    for f in store.q("SELECT id, path FROM files WHERE duration IS NULL"):
        if not os.path.exists(f["path"]):
            continue
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f["path"]],
                           capture_output=True, text=True, timeout=60)
        try:
            store.x("UPDATE files SET duration=? WHERE id=?", float(r.stdout.strip()), f["id"])
        except ValueError:
            store.x("UPDATE files SET duration=0 WHERE id=?", f["id"])  # no duration to find; don't try again


# ---------- auth: one optional password, a cookie holding an HMAC of its hash ----------
_secret_file = store.DATA / "secret"
if not _secret_file.exists():
    _secret_file.write_bytes(os.urandom(32))
SECRET = _secret_file.read_bytes()


def token(pw_hash):
    return hmac.new(SECRET, pw_hash.encode(), "sha256").hexdigest()


@app.middleware("http")
async def auth(request: Request, call_next):
    pw = store.get_settings()["password"]
    if pw and request.url.path.startswith("/api/") and request.url.path != "/api/login":
        if not hmac.compare_digest(request.cookies.get("stash", ""), token(pw)):
            return JSONResponse({"detail": "login"}, 401)
    return await call_next(request)


@app.post("/api/login")
async def login(body: dict):
    pw = store.get_settings()["password"]
    if pw and not hmac.compare_digest(store.hash_password(body.get("password", "")), pw):
        raise HTTPException(403, "wrong password")
    r = JSONResponse({"ok": True})
    r.set_cookie("stash", token(pw), max_age=60 * 60 * 24 * 365, httponly=True, samesite="lax")
    return r


# ---------- metadata ----------
def page_thumb(url):
    """The page's own preview image (og:image), for sites where yt-dlp finds no thumbnail."""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=6) as r:
            html = r.read(400_000).decode("utf-8", "replace")
    except Exception:
        return None
    for prop in ("og:image", "twitter:image"):
        for tag in re.findall(r"<meta[^>]+>", html):
            if prop in tag and (m := re.search(r'content=["\']([^"\']+)', tag)):
                return m.group(1).replace("&amp;", "&")
    return None


@app.get("/api/info")
def info(url: str):
    opts = {"quiet": True, "extract_flat": "in_playlist", "skip_download": True}
    if store.COOKIES.exists():
        opts["cookiefile"] = str(store.COOKIES)
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            i = ydl.extract_info(url, download=False)
    except Exception as e:
        raise HTTPException(400, str(e).removeprefix("ERROR: "))
    formats = [
        {
            "id": f["format_id"],
            "ext": f.get("ext"),
            "res": f.get("resolution") or ("audio only" if f.get("vcodec") == "none" else ""),
            "note": f.get("format_note") or "",
            "size": f.get("filesize") or f.get("filesize_approx"),
            "vcodec": f.get("vcodec"),
            "acodec": f.get("acodec"),
            "fps": f.get("fps"),
        }
        for f in i.get("formats") or []
        if f.get("format_id") and f.get("protocol") != "mhtml"  # storyboards
    ]
    thumbs = i.get("thumbnails") or []
    return {
        "title": i.get("title"),
        "uploader": i.get("uploader") or i.get("channel"),
        "duration": i.get("duration"),
        "thumb": i.get("thumbnail") or (thumbs[-1]["url"] if thumbs else None) or page_thumb(url),
        "playlist": i.get("_type") == "playlist",
        "count": i.get("playlist_count") or len(i.get("entries") or []),
        "formats": formats,
        "subs": sorted(i.get("subtitles") or {}),
    }


# ---------- jobs ----------
@app.get("/api/jobs")
def jobs():
    return [store.job_dict(j) for j in store.q("SELECT * FROM jobs ORDER BY id DESC LIMIT 200")]


@app.post("/api/jobs")
def add_job(body: dict):
    url = (body.get("url") or "").strip()
    if not url.startswith(("http://", "https://")):
        raise HTTPException(400, "not a link")
    opts = body.get("opts") or {}
    opts.setdefault("target", store.get_settings()["default_target"])
    job_id = store.x(
        "INSERT INTO jobs (url, opts, status, title, thumb, created) VALUES (?,?,?,?,?,?)",
        url, json.dumps(opts), "queued", body.get("title"), body.get("thumb"), store.now(),
    )
    worker.wake()
    broadcast(job_id)
    if not body.get("thumb"):  # queued without a lookup (share sheet): fetch a preview on the side

        def fill():
            if thumb := page_thumb(url):
                store.x("UPDATE jobs SET thumb=COALESCE(thumb, ?) WHERE id=?", thumb, job_id)
                broadcast(job_id)

        threading.Thread(target=fill, daemon=True).start()
    return store.get_job(job_id)


@app.post("/api/jobs/{job_id}/cancel")
def cancel(job_id: int):
    worker.cancel(job_id)
    broadcast(job_id)
    return {"ok": True}


@app.post("/api/jobs/{job_id}/again")
def again(job_id: int):
    """A new job with the same link and options; the old one leaves the queue."""
    old = store.get_job(job_id)
    if not old or old["status"] in ("queued", "running"):
        raise HTTPException(409, "still in the queue")
    new = add_job({"url": old["url"], "opts": old["opts"], "title": old["title"], "thumb": old["thumb"]})
    store.forget_jobs("id=?", job_id)
    detach_files()
    return new


@app.delete("/api/jobs/{job_id}")
def remove_job(job_id: int):
    store.forget_jobs("id=?", job_id)
    return detach_files()


@app.delete("/api/jobs")
def clear_jobs():
    store.forget_jobs("1")
    return detach_files()


def detach_files():
    # SQLite hands a freed job id to the next job; its files must not show up under that one
    store.x("UPDATE files SET job_id=NULL WHERE job_id NOT IN (SELECT id FROM jobs)")
    return {"ok": True}


@app.get("/api/events")
async def events(request: Request):
    queue = asyncio.Queue()
    clients.add(queue)

    async def stream():
        try:
            while not await request.is_disconnected():
                try:
                    job = await asyncio.wait_for(queue.get(), 15)
                    yield f"data: {json.dumps(job)}\n\n"
                except asyncio.TimeoutError:
                    yield ": ping\n\n"  # keeps proxies from closing an idle stream
        finally:
            clients.discard(queue)

    return StreamingResponse(stream(), media_type="text/event-stream")


# ---------- files ----------
def get_file(file_id):
    rows = store.q("SELECT * FROM files WHERE id=?", file_id)
    if not rows:
        raise HTTPException(404)
    return store.file_dict(rows[0])


@app.get("/api/files")
def files():
    return [store.file_dict(f) for f in store.q("SELECT * FROM files ORDER BY id DESC LIMIT 500")]


@app.get("/api/files/{file_id}/raw")
def raw(file_id: int, download: bool = False):
    f = get_file(file_id)
    if not f["exists"]:
        raise HTTPException(410, "file is gone")
    return FileResponse(f["path"], filename=f["name"], content_disposition_type="attachment" if download else "inline")


@app.get("/api/files/{file_id}/thumb")
def thumb(file_id: int):
    """A frame (or the embedded cover) cut from the file, for sites that give no thumbnail; cached in data/thumbs."""
    out = store.DATA / "thumbs" / f"{file_id}.jpg"
    if not out.exists():
        f = get_file(file_id)
        if not f["exists"]:
            raise HTTPException(404)
        out.parent.mkdir(exist_ok=True)
        # thumbnail filter: the most typical frame of the first 100, skips black intros
        cmd = ["ffmpeg", "-v", "error", "-y", "-i", f["path"], "-vf", "thumbnail,scale=480:-2", "-frames:v", "1", str(out)]
        if subprocess.run(cmd, capture_output=True, timeout=60).returncode or not out.exists():
            out.unlink(missing_ok=True)
            raise HTTPException(404, "no picture in this file")
    return FileResponse(out, headers={"Cache-Control": "max-age=86400"})


@app.patch("/api/files/{file_id}")
def rename(file_id: int, body: dict):
    f = get_file(file_id)
    name = (body.get("name") or "").strip()
    if not name or "/" in name or name in (".", ".."):
        raise HTTPException(400, "bad name")
    new = os.path.join(os.path.dirname(f["path"]), name)
    if os.path.exists(new):
        raise HTTPException(409, "a file with that name exists")
    os.rename(f["path"], new)
    store.x("UPDATE files SET path=? WHERE id=?", new, file_id)
    store.take_path(new, file_id)
    return get_file(file_id)


@app.post("/api/files/{file_id}/move")
def move(file_id: int, body: dict):
    f = get_file(file_id)
    target = body.get("target")
    if not f["exists"]:
        raise HTTPException(410, "file is gone")
    # the device cache gets cleaned out, so it is not a place to move files to
    if target == "device":
        raise HTTPException(400, "unknown target")
    try:
        new = os.path.join(worker.target_dir({"target": target}, store.get_settings()), f["name"])
    except ValueError as e:
        raise HTTPException(400, str(e))
    if new == f["path"]:
        return f
    if os.path.exists(new):
        raise HTTPException(409, "a file with that name exists there")
    shutil.move(f["path"], new)  # targets can be different disks, so no os.rename
    store.x("UPDATE files SET path=?, target=? WHERE id=?", new, target, file_id)
    store.take_path(new, file_id)
    return get_file(file_id)


@app.get("/api/files/{file_id}/jellyfin")
def jellyfin_guess(file_id: int):
    return jellyfin.parse_name(get_file(file_id)["name"])


@app.get("/api/tmdb")
def tmdb(kind: str, query: str, year: str = ""):
    key = store.get_settings()["tmdb_key"].strip()
    if not key:
        raise HTTPException(400, "Add a TMDB API key in Settings to look titles up. You can still type the title yourself.")
    try:
        return jellyfin.tmdb_search(key, kind, query, year)
    except Exception as e:
        raise HTTPException(502, jellyfin.why("TMDB", e))


def jellyfin_library(path, size):
    """The library folder a file goes to: the one it is already in, else the main one while it keeps
    JELLYFIN_MIN_FREE free after the move, else the overflow disk."""
    libs = [lib for lib in (store.JELLYFIN, store.JELLYFIN_OVERFLOW) if lib.is_dir() and store.mounted(lib)]
    if not libs:
        raise HTTPException(400, f"There is no Jellyfin library at {store.JELLYFIN}. Mount it there in compose.yml.")
    return jellyfin.pick_library(path, size, libs, lambda lib: shutil.disk_usage(lib).free, store.JELLYFIN_MIN_FREE)


@app.post("/api/files/{file_id}/jellyfin")
def send_to_jellyfin(file_id: int, body: dict):
    """Moves the file (and its subtitles) into the Jellyfin library under Jellyfin's naming, then lets Jellyfin know.
    With "preview" it only says where the file would go."""
    f = get_file(file_id)
    try:
        rel = jellyfin.target_path(body, os.path.splitext(f["name"])[1])
    except ValueError as e:
        raise HTTPException(400, str(e))
    if body.get("preview"):
        return {"path": rel}
    if not f["exists"]:
        raise HTTPException(410, "file is gone")
    lib = jellyfin_library(f["path"], os.path.getsize(f["path"]))
    new = str(lib / rel)
    stem, new_stem = os.path.splitext(f["path"])[0], os.path.splitext(new)[0]
    subs = [(stem + x, new_stem + x) for x in jellyfin.sidecars(f["path"])]
    s, warnings = store.get_settings(), []
    if new != f["path"]:  # sent before already: only the rescan again
        if taken := [b for a, b in [(f["path"], new), *subs] if os.path.exists(b)]:
            raise HTTPException(409, f"Jellyfin already has {os.path.relpath(taken[0], lib)}")
        os.makedirs(os.path.dirname(new), exist_ok=True)
        shutil.move(f["path"], new)  # the library can be another disk, so no os.rename
        # a destination that holds the Jellyfin library keeps the file listed under it
        target = next((t["id"] for t in s["targets"] if new.startswith(t["path"].rstrip("/") + "/")), "jellyfin")
        store.x("UPDATE files SET path=?, target=? WHERE id=?", new, target, file_id)
        store.take_path(new, file_id)
        for a, b in subs:
            try:
                shutil.move(a, b)
            except OSError as e:
                warnings.append(f"Subtitle {os.path.basename(a)} stayed behind: {e.strerror}.")
    # subtitles that came along now, Jellyfin's downloaded ones as they arrive
    threading.Thread(target=subsync.watch, args=(new,), daemon=True).start()
    if s["jellyfin_url"] and s["jellyfin_key"]:
        try:
            jellyfin.refresh(s["jellyfin_url"], s["jellyfin_key"])
        except Exception as e:
            warnings.append(jellyfin.why("Jellyfin", e))
    else:
        warnings.append("Jellyfin URL or API key is missing in Settings, so Jellyfin was not told to rescan.")
    return {"file": get_file(file_id), "warnings": warnings}


@app.post("/api/files/{file_id}/subsync")
def sync_subtitles(file_id: int):
    """Syncs every subtitle next to the file to its audio, now (takes a while: ffsubsync listens to the whole file)."""
    f = get_file(file_id)
    if not f["exists"]:
        raise HTTPException(410, "file is gone")
    return subsync.sync_all(f["path"])


@app.delete("/api/files/{file_id}")
def delete_file(file_id: int):
    f = get_file(file_id)
    if f["exists"]:
        os.remove(f["path"])
    (store.DATA / "thumbs" / f"{file_id}.jpg").unlink(missing_ok=True)
    store.x("DELETE FROM files WHERE id=?", file_id)
    if f["job_id"] and store.get_job(f["job_id"]):
        broadcast(f["job_id"])  # its queue row now shows the file as deleted
    return {"ok": True}


# ---------- statistics ----------
@app.get("/api/stats")
def stats():
    files = [store.file_dict(f) for f in store.q("SELECT * FROM files")]
    here = [f for f in files if f["exists"]]
    audio = lambda f: f["name"].rsplit(".", 1)[-1].lower() in ("mp3", "m4a", "opus", "flac", "ogg", "wav", "aac")
    day = 86400
    today = int(time.time() // day)
    per_day = [0] * 30
    for f in files:
        ago = today - int(f["created"] // day)
        if 0 <= ago < 30:
            per_day[29 - ago] += 1
    sources = {}
    for f in files:
        sources[f["source"] or "?"] = sources.get(f["source"] or "?", 0) + 1
    places = {}
    for f in here:
        places[f["target"]] = places.get(f["target"], 0) + (f["size"] or 0)
    outcomes = {}
    for r in store.q("SELECT status, COUNT(*) n FROM jobs GROUP BY status UNION ALL SELECT status, n FROM tally"):
        outcomes[r["status"]] = outcomes.get(r["status"], 0) + r["n"]
    # all time: one bar per month, from the first download to this month
    months = {}
    for f in files:
        m = time.strftime("%Y-%m", time.localtime(f["created"]))
        months[m] = months.get(m, 0) + 1
    per_month = []
    if months:
        y, m = map(int, min(months).split("-"))
        while f"{y}-{m:02}" <= time.strftime("%Y-%m"):
            per_month.append([f"{y}-{m:02}", months.get(f"{y}-{m:02}", 0)])
            y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return {
        "files": len(files),
        "here": len(here),
        "used": sum(f["size"] or 0 for f in here),
        "seconds": sum(f["duration"] or 0 for f in files),
        "per_day": per_day,  # oldest first, the last one is today
        "first_day": (today - 29) * day,
        "per_month": per_month,  # [["2026-11", n], ...], oldest first
        "sources": sorted(sources.items(), key=lambda s: -s[1]),
        "kinds": {k: {"count": len(fs), "bytes": sum(f["size"] or 0 for f in fs if f["exists"])}
                  for k, fs in (("video", [f for f in files if not audio(f)]), ("audio", [f for f in files if audio(f)]))},
        "places": places,
        "outcomes": outcomes,
    }


# ---------- settings ----------
MASK = "••••••••"  # stands in for a secret that is set; saving it back changes nothing


def public_settings():
    s = store.get_settings()
    for f in store.FIELDS:
        if f.get("secret") and s[f["key"]]:
            s[f["key"]] = MASK
    s["password"] = bool(s["password"])
    s["cookies"] = store.COOKIES.exists()
    s["version"] = yt_dlp.version.__version__
    s["root"] = str(store.ROOT)
    s["fields"] = store.FIELDS
    return s


@app.get("/api/settings")
def settings():
    return public_settings()


@app.put("/api/settings")
def save(body: dict):
    patch = {k: store.clean(k, v) for k, v in body.items() if k in store.DEFAULTS and k != "password" and v != MASK}
    for t in patch.get("targets", []):
        path = store.inside_root(t["path"])
        if not path:
            raise HTTPException(400, f"{t['path']} is not inside {store.ROOT}")
        if not store.mounted(path):
            raise HTTPException(400, f"{t['path']} is not a mounted folder: files there are lost when the container is rebuilt. Add it as a volume in compose.yml, or pick a folder inside one that is.")
        t["path"] = str(path)
    if "new_password" in body:
        patch["password"] = store.hash_password(body["new_password"])
    store.save_settings(patch)
    worker.wake()  # concurrency may have gone up
    r = JSONResponse(public_settings())
    if "password" in patch:  # keep the person who set it logged in
        r.set_cookie("stash", token(patch["password"]), max_age=60 * 60 * 24 * 365, httponly=True, samesite="lax")
    return r


@app.get("/api/browse")
def browse(path: str = ""):
    p = store.inside_root(path or store.ROOT)
    if not p or not p.is_dir():
        raise HTTPException(400, "not a folder inside the mounted root")
    dirs = sorted(d.name for d in p.iterdir() if d.is_dir() and not d.name.startswith("."))
    return {"path": str(p), "parent": str(p.parent) if p != store.ROOT else None, "dirs": dirs}


@app.post("/api/mkdir")
def mkdir(body: dict):
    p = store.inside_root(os.path.join(body.get("path", ""), body.get("name", "")))
    if not p or not body.get("name") or "/" in body["name"]:
        raise HTTPException(400, "bad folder name")
    if not store.mounted(p):
        raise HTTPException(400, "not inside a mounted folder: it would be lost when the container is rebuilt")
    p.mkdir(exist_ok=True)
    return {"path": str(p)}


@app.post("/api/cookies")
async def cookies(file: UploadFile):
    store.COOKIES.write_bytes(await file.read())
    return public_settings()


@app.delete("/api/cookies")
def delete_cookies():
    store.COOKIES.unlink(missing_ok=True)
    return public_settings()


@app.post("/api/backgrounds")
async def add_background(request: Request):
    """A background image, already scaled down and re-encoded by the browser."""
    kind = request.headers.get("content-type", "")
    ext = {"image/webp": "webp", "image/jpeg": "jpg", "image/png": "png"}.get(kind)
    body = await request.body()
    if not ext or len(body) > 15_000_000:
        raise HTTPException(400, "not a usable image")
    name = f"{os.urandom(8).hex()}.{ext}"
    (store.BACKGROUNDS / name).write_bytes(body)
    # shortcut: images of deleted backgrounds stay in data/backgrounds; sweep them if that ever matters
    return {"url": f"/api/backgrounds/{name}"}


@app.get("/api/backgrounds/{name}")
def background(name: str):
    f = store.BACKGROUNDS / os.path.basename(name)
    if not f.is_file():
        raise HTTPException(404)
    return FileResponse(f, headers={"Cache-Control": "max-age=31536000, immutable"})


@app.post("/api/update")
def update():
    r = subprocess.run([sys.executable, "-m", "pip", "install", "-U", "--no-cache-dir", "yt-dlp"], capture_output=True, text=True)
    if r.returncode:
        raise HTTPException(500, r.stderr[-500:])

    def restart():  # the new yt-dlp only loads in a fresh process
        time.sleep(1)
        os.execv(sys.executable, [sys.executable] + sys.argv)

    threading.Thread(target=restart, daemon=True).start()
    return {"ok": True, "log": r.stdout.strip().splitlines()[-1]}


# ---------- web app ----------
if WEB.exists():
    app.mount("/assets", StaticFiles(directory=WEB / "assets"), name="assets")

    @app.get("/{path:path}")
    def spa(path: str):
        f = (WEB / path).resolve()
        return FileResponse(f if f.is_file() and WEB in f.parents else WEB / "index.html")


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 8005)))
