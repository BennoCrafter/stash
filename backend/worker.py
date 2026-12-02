"""Download workers: turn a job into yt-dlp CLI-style args and run them through the library."""

import json
import os
import shlex
import threading
import time

import yt_dlp

import store

MAX_WORKERS = 8
cancelled = set()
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
    elif kind == "format":
        a += ["-f", o["format_id"]]
    else:
        q = o.get("quality", "best")
        a += ["-f", "bv*+ba/b" if q == "best" else f"bv*[height<={q}]+ba/b[height<={q}]"]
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


def overall(d):
    """One 0..1 progress for the whole job: video and audio streams weighted by size, playlist items in turn."""
    info = d.get("info_dict", {})
    total = d.get("total_bytes") or d.get("total_bytes_estimate")
    frac = 1.0 if d["status"] == "finished" else min(d.get("downloaded_bytes", 0) / total, 1) if total else 0
    parts = info.get("requested_formats") or []
    ids = [f.get("format_id") for f in parts]
    if info.get("format_id") in ids:
        sizes = [f.get("filesize") or f.get("filesize_approx") or 0 for f in parts]
        if not all(sizes):
            sizes = [1] * len(parts)
        i = ids.index(info["format_id"])
        frac = (sum(sizes[:i]) + frac * sizes[i]) / sum(sizes)
    n = info.get("n_entries") or info.get("playlist_count")
    if n and info.get("playlist_index"):
        # playlist_index is the position in the whole list; with --playlist-items use the autonumber instead
        k = info.get("playlist_autonumber") or info["playlist_index"]
        frac = (min(k, n) - 1 + frac) / n
    return frac


def target_dir(o, s):
    if o.get("target") == "device":
        return str(store.CACHE)
    t = next((t for t in s["targets"] if t["id"] == o.get("target")), None)
    path = t and store.inside_root(t["path"])
    if not path:
        raise ValueError("unknown target")
    path.mkdir(parents=True, exist_ok=True)
    return str(path)


def run(job):
    jid, o, s = job["id"], json.loads(job["opts"]), store.get_settings()
    last = [0.0]

    def progress(d):
        if jid in cancelled:
            raise yt_dlp.utils.DownloadCancelled()
        # throttled, but a part's last tick always gets through so the bar ends where it should
        if d["status"] == "downloading" and time.time() - last[0] < 0.4:
            return
        last[0] = time.time()
        info = d.get("info_dict", {})
        n = info.get("n_entries") or info.get("playlist_count")
        store.x(
            "UPDATE jobs SET progress=?, speed=?, eta=?, item=? WHERE id=?",
            overall(d),
            d.get("speed"),
            d.get("eta"),
            f"{info.get('playlist_autonumber') or info.get('playlist_index')}/{n}" if n else None,
            jid,
        )
        notify(jid)

    def finished(d):
        # MoveFiles is the last postprocessor: the file is at its final path now.
        if d["status"] == "started" and d["postprocessor"] == "Merger":
            store.x("UPDATE jobs SET speed=NULL, eta=NULL WHERE id=?", jid)  # the UI then shows "processing"
            notify(jid)
        if d["status"] == "finished" and d["postprocessor"] == "MoveFiles":
            info = d["info_dict"]
            path = info["filepath"]
            # jobs queued without a lookup (share sheet) learn their title here
            store.x("UPDATE jobs SET title=COALESCE(title, ?), thumb=COALESCE(thumb, ?) WHERE id=?",
                    info.get("playlist_title") or info.get("title"), info.get("thumbnail"), jid)
            store.x(
                "INSERT INTO files (job_id, path, title, thumb, target, size, created) VALUES (?,?,?,?,?,?,?)",
                jid, path, info.get("title"), info.get("thumbnail"), o.get("target"),
                os.path.getsize(path) if os.path.exists(path) else 0, store.now(),
            )

    try:
        opts = yt_dlp.parse_options(build_args(o, s, target_dir(o, s))).ydl_opts
        opts.update(progress_hooks=[progress], postprocessor_hooks=[finished], quiet=True, noprogress=True)
        with yt_dlp.YoutubeDL(opts) as ydl:
            if ydl.download([job["url"]]):
                raise RuntimeError("some items failed")
        status, error = "done", None
    except yt_dlp.utils.DownloadCancelled:
        status, error = "cancelled", None
    except Exception as e:  # yt-dlp raises many types; all end the job with its message
        status, error = "error", str(e).removeprefix("ERROR: ")
    store.x("UPDATE jobs SET status=?, error=?, progress=? WHERE id=?",
            status, error, 1 if status == "done" else job["progress"], jid)
    cancelled.discard(jid)
    if o.get("target") == "device":
        store.evict_cache()
    notify(jid)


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
