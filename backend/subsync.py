"""Subtitles in step with the video: ffsubsync shifts each one to the speech in the audio, in place."""

import os
import shutil
import subprocess
import sys
import time

from jellyfin import sidecars

TEXT = (".srt", ".ass", ".ssa", ".vtt")  # picture subtitles (.sup, .idx/.sub) have no text timing to shift
# the venv's bin first: in development the server runs without the venv activated
FFSUBSYNC = shutil.which("ffsubsync", path=os.path.dirname(sys.executable) + os.pathsep + os.environ.get("PATH", "")) or "ffsubsync"


def log(*a):
    print("subsync:", *a, file=sys.stderr, flush=True)


def sync(video, sub):
    """Syncs one subtitle file to the video; the file is only replaced when ffsubsync succeeds. None, or what went wrong."""
    if not sub.lower().endswith(TEXT):
        return "picture subtitles can't be synced"
    folder, name = os.path.split(sub)
    tmp = os.path.join(folder, ".stash-sync-" + name)  # same extension, so ffsubsync writes the same format
    try:
        # wide COLUMNS: its log is not wrapped, so an error stays on one line
        r = subprocess.run([FFSUBSYNC, video, "-i", sub, "-o", tmp], capture_output=True, text=True, timeout=1800,
                           env={**os.environ, "COLUMNS": "1000"})
        # it can exit 0 after a failure, so the output decides
        if r.returncode or not os.path.exists(tmp) or not os.path.getsize(tmp):
            errors = [line.strip() for line in r.stderr.splitlines() if "error" in line.lower()]
            return (errors[-1] if errors else "nothing in it to sync")[-300:]
        os.replace(tmp, sub)
        return None
    except (OSError, subprocess.SubprocessError) as e:
        return str(e)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def sync_all(video):
    """Syncs every subtitle next to the video: [{name, error}], error None when it worked."""
    stem = os.path.splitext(video)[0]
    results = []
    for x in sidecars(video):
        error = sync(video, stem + x)
        log(os.path.basename(stem + x), error or "synced")
        results.append({"name": os.path.basename(stem + x), "error": error})
    return results


def ready(video, done, last):
    """One look at the video's folder: subtitles not in `done` whose size and time match the last look's
    (so nobody is still writing them), and this look's {suffix: (size, mtime)} to pass in next time."""
    stem = os.path.splitext(video)[0]
    now = {}
    for x in sidecars(video):
        if x not in done and x.lower().endswith(TEXT):
            st = os.stat(stem + x)
            now[x] = (st.st_size, st.st_mtime)
    return [x for x, v in now.items() if v[0] and last.get(x) == v], now


def watch(video, minutes=15, every=20):
    """Syncs the subtitles there now, then the ones arriving (Jellyfin's OpenSubtitles plugin after its scan) for a while."""
    try:
        sync_all(video)
        stem, done, last = os.path.splitext(video)[0], set(sidecars(video)), {}
        end = time.time() + minutes * 60
        while time.time() < end and os.path.exists(video):
            time.sleep(every)
            new, last = ready(video, done, last)
            for x in new:
                done.add(x)
                log(os.path.basename(stem + x), sync(video, stem + x) or "synced")
    except Exception as e:  # a background helper: log, never take anything down
        log(video, e)
