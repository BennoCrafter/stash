"""One download in its own process, so cancelling can kill it (and its ffmpeg) at any moment.

Usage: python3 dl.py URL ARGS_JSON. Prints one JSON event per line: progress, processing, file, error.
"""

import json
import sys
import time

import yt_dlp


def emit(**event):
    print(json.dumps(event), flush=True)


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


class Log:
    """yt-dlp talks through this instead of the terminal; warnings and errors go to the job's log."""

    def debug(self, msg):
        pass

    info = debug

    def warning(self, msg):
        emit(type="log", message=msg)

    def error(self, msg):
        emit(type="error", message=msg.removeprefix("ERROR: "))


def main(url, args):
    last = [0.0]

    def progress(d):
        # throttled, but a part's last tick always gets through so the bar ends where it should
        if d["status"] == "downloading" and time.time() - last[0] < 0.4:
            return
        last[0] = time.time()
        info = d.get("info_dict", {})
        n = info.get("n_entries") or info.get("playlist_count")
        item = f"{info.get('playlist_autonumber') or info.get('playlist_index')}/{n}" if n else None
        emit(type="progress", progress=overall(d), speed=d.get("speed"), eta=d.get("eta"), item=item)

    def post(d):
        if d["status"] == "started" and d["postprocessor"] in ("Merger", "ExtractAudio"):
            emit(type="processing")
        # MoveFiles is the last postprocessor: the file is at its final path now
        if d["status"] == "finished" and d["postprocessor"] == "MoveFiles":
            info = d["info_dict"]
            emit(type="file", path=info["filepath"], title=info.get("title"), thumb=info.get("thumbnail"),
                 job_title=info.get("playlist_title") or info.get("title"), duration=info.get("duration"),
                 source=info.get("webpage_url") or info.get("original_url"))

    opts = yt_dlp.parse_options(args).ydl_opts
    opts.update(progress_hooks=[progress], postprocessor_hooks=[post], logger=Log(), quiet=True, noprogress=True)
    with yt_dlp.YoutubeDL(opts) as ydl:
        return ydl.download([url])


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1], json.loads(sys.argv[2])))
    except Exception as e:  # DownloadError and friends: the message is the job's error
        emit(type="error", message=str(e).removeprefix("ERROR: "))
        sys.exit(1)
