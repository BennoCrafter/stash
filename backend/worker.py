"""Download workers: turn a job into yt-dlp command line args and run each in its own process (dl.py)."""

import json
import os
import shlex
import signal
import subprocess
import sys
import threading

import store

MAX_WORKERS = 8
DL = os.path.join(os.path.dirname(__file__), "dl.py")
cancelled = set()
procs = {}  # job id -> running download process
notify = lambda job_id: None  # app.py swaps in the SSE broadcaster
_claim = threading.Lock()
_wake = threading.Event()


def build_args(o, s, dest):
    """Map the UI options to yt-dlp command line args; parse_options then gets the order of postprocessors right."""
    template = s["template"]
    if o.get("playlist"):
        template = "%(playlist_title)s/%(playlist_index)03d - " + template
    clip = o.get("clip_start") or o.get("clip_end")
    if clip:  # a clip must not reuse (and skip as "already downloaded") the full video's name
        template = template.replace(".%(ext)s", " (clip %(section_start)d-%(section_end)d).%(ext)s")
    a = ["-P", dest, "-o", template, "--embed-metadata", "--no-progress"]
    a += ["--yes-playlist"] if o.get("playlist") else ["--no-playlist"]
    if o.get("playlist") and o.get("items"):
        a += ["--playlist-items", o["items"]]
    kind = o.get("kind", "video")
    if kind == "audio":
        a += ["-f", "ba/b", "-x", "--audio-format", o.get("audio_format", "mp3"), "--embed-thumbnail"]
        a += ["--audio-quality", o.get("audio_quality") or "0"]
    elif kind == "format":
        a += ["-f", o["format_id"]]
    else:
        q = o.get("quality", "best")
        # the trailing fallbacks: any video at all, then audio only (SoundCloud and other audio sites)
        a += ["-f", ("bv*+ba/b" if q == "best" else f"bv*[height<={q}]+ba/b[height<={q}]/bv*+ba/b") + "/ba/b*"]
        a += ["--merge-output-format", o.get("container", "mp4"), "--embed-thumbnail"]
    if o.get("subs"):
        a += ["--write-subs", "--sub-langs", o.get("sub_langs") or s["sub_langs"]]
        if kind != "audio":
            a += ["--embed-subs"]
    if clip:
        a += ["--download-sections", f"*{o.get('clip_start') or '0'}-{o.get('clip_end') or 'inf'}"]
        a += ["--force-keyframes-at-cuts"]
    if store.COOKIES.exists():
        a += ["--cookies", str(store.COOKIES)]
    if s["rate_limit"]:
        a += ["-r", s["rate_limit"]]
    return a + shlex.split(s["extra_args"])


def target_dir(o, s):
    if o.get("target") == "device":
        return str(store.CACHE)
    t = next((t for t in s["targets"] if t["id"] == o.get("target")), None)
    path = t and store.inside_root(t["path"])
    if not path:
        raise ValueError("unknown target")
    if not store.mounted(path):
        raise ValueError(f"{path} is not a mounted folder; files there would be lost when the container is rebuilt")
    path.mkdir(parents=True, exist_ok=True)
    return str(path)


def run(job):
    jid, o, s = job["id"], json.loads(job["opts"]), store.get_settings()
    error, log = None, []
    try:
        args = build_args(o, s, target_dir(o, s))
    except ValueError as e:
        return finish(job, o, "error", str(e))
    # own session: a cancel kills the whole group, ffmpeg included
    proc = subprocess.Popen([sys.executable, DL, job["url"], json.dumps(args)], stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, start_new_session=True)
    procs[jid] = proc
    if jid in cancelled:  # cancelled between claim and start
        kill(proc)
    for line in proc.stdout:
        try:
            e = json.loads(line)
        except ValueError:  # a crash's traceback, not one of dl.py's events
            log.append(line.rstrip())
            error = line.strip() or error
            continue
        if e["type"] in ("log", "error"):
            log.append(e["message"])
        if e["type"] == "progress":
            store.x("UPDATE jobs SET progress=?, speed=?, eta=?, item=? WHERE id=?", e["progress"], e["speed"], e["eta"], e["item"], jid)
        elif e["type"] == "processing":
            store.x("UPDATE jobs SET progress=1, speed=NULL, eta=NULL WHERE id=?", jid)  # the UI then shows "processing"
        elif e["type"] == "file":
            # jobs queued without a lookup (share sheet) learn their title here
            store.x("UPDATE jobs SET title=COALESCE(title, ?), thumb=COALESCE(thumb, ?) WHERE id=?", e["job_title"], e["thumb"], jid)
            path = e["path"]
            fid = store.x(
                "INSERT INTO files (job_id, path, title, thumb, target, size, created, source, duration) VALUES (?,?,?,?,?,?,?,?,?)",
                jid, path, e["title"], e["thumb"], o.get("target"), os.path.getsize(path) if os.path.exists(path) else 0, store.now(),
                store.site(e.get("source") or job["url"]), e.get("duration"),
            )
            store.take_path(path, fid)
        elif e["type"] == "error":
            error = e["message"]
        if e["type"] != "log":
            notify(jid)
    proc.wait()
    procs.pop(jid, None)
    # kept for the "details" view in the UI
    store.x("UPDATE jobs SET log=? WHERE id=?", "\n".join(["$ yt-dlp " + " ".join(args) + " " + job["url"], *log[-300:]]), jid)
    if jid in cancelled:
        finish(job, o, "cancelled", None)
    elif proc.returncode:
        finish(job, o, "error", error or f"yt-dlp stopped (exit {proc.returncode})")
    else:
        finish(job, o, "done", None)


def finish(job, o, status, error):
    jid = job["id"]
    store.x("UPDATE jobs SET status=?, error=?, progress=CASE WHEN ?='done' THEN 1 ELSE progress END, speed=NULL, eta=NULL, "
            "nfiles=(SELECT COUNT(*) FROM files WHERE job_id=?) WHERE id=?", status, error, status, jid, jid)
    cancelled.discard(jid)
    if o.get("target") == "device":
        store.evict_cache()
    notify(jid)


def kill(proc):
    try:
        os.killpg(proc.pid, signal.SIGKILL)  # ffmpeg would otherwise take its time finishing up
    except ProcessLookupError:
        pass  # already gone


def cancel(jid):
    """Queued: drop it. Running: kill its process; run() then marks it cancelled."""
    store.x("UPDATE jobs SET status='cancelled' WHERE id=? AND status='queued'", jid)
    if jid in procs:
        cancelled.add(jid)
        kill(procs[jid])
    elif store.q("SELECT status FROM jobs WHERE id=?", jid) == [{"status": "running"}]:
        cancelled.add(jid)  # claimed but not started yet


def claim():
    with _claim:
        running = store.q("SELECT COUNT(*) n FROM jobs WHERE status='running'")[0]["n"]
        if running >= int(store.get_settings()["concurrency"]):
            return None
        rows = store.q("SELECT * FROM jobs WHERE status='queued' ORDER BY id LIMIT 1")
        if rows:
            store.x("UPDATE jobs SET status='running', error=NULL WHERE id=?", rows[0]["id"])
            notify(rows[0]["id"])
        return rows[0] if rows else None


def loop():
    while True:
        job = claim()
        if job:
            run(job)
            _wake.set()  # a slot freed up
        else:
            _wake.wait(2)
            _wake.clear()


def wake():
    _wake.set()


def start():
    for _ in range(MAX_WORKERS):
        threading.Thread(target=loop, daemon=True).start()
