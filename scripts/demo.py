"""Fills a throwaway Stash instance with made-up downloads, for screenshots and trying the UI.

    python3 scripts/demo.py /tmp/stash-demo
    STASH_DATA=/tmp/stash-demo/data STASH_ROOT=/tmp/stash-demo/mnt python3 backend/app.py

Then (the server resets running jobs on start, so this marks one as running again):

    python3 scripts/demo.py /tmp/stash-demo --running

Nothing is downloaded: concurrency is 0, so the queued jobs just wait. Needs ffmpeg for thumbnails and the audio.
"""

import json
import os
import random
import subprocess
import sys
import time
from pathlib import Path

base = Path(sys.argv[1]).resolve()
os.environ["STASH_DATA"] = str(base / "data")
os.environ["STASH_ROOT"] = str(base / "mnt")
sys.path.insert(0, str(Path(__file__).parent.parent / "backend"))
import store  # noqa: E402  (needs the paths above)

if "--running" in sys.argv:
    store.x("UPDATE jobs SET status='running', progress=0.63, speed=8.4e6, eta=42 WHERE title=?", "Alpine Lakes: Hiking the Dolomites")
    sys.exit()

random.seed(7)
now = time.time()
DAY = 86400
targets = {"films": base / "mnt/films", "music": base / "mnt/music", "downloads": base / "mnt/downloads"}
for p in targets.values():
    p.mkdir(parents=True, exist_ok=True)
store.save_settings({
    "targets": [
        {"id": "films", "name": "Films", "path": str(targets["films"])},
        {"id": "music", "name": "Music", "path": str(targets["music"])},
        {"id": "downloads", "name": "Downloads", "path": str(targets["downloads"])},
    ],
    "default_target": "films",
    "concurrency": 0,  # keeps the demo jobs from being downloaded
    "layout": "split",
})

# made-up titles: (title, site, kind, target, minutes, MB)
VIDEOS = [
    ("Northern Lights Timelapse in 4K", "youtube.com", "films", 14, 812),
    ("How Mechanical Watches Work", "youtube.com", "downloads", 18, 286),
    ("Sourdough from Scratch: the Full Guide", "youtube.com", "downloads", 26, 402),
    ("Coastline Drone Flight, Portugal", "vimeo.com", "films", 9, 1240),
    ("Building a Tiny Cabin in 30 Days", "youtube.com", "films", 41, 958),
    ("Wie kommt der Strom in die Steckdose?", "ardmediathek.de", "downloads", 29, 512),
    ("The Night Train to Lisbon (Documentary)", "arte.tv", "films", 52, 1630),
    ("Restoring a 1970s Racing Bike", "youtube.com", "downloads", 22, 344),
    ("Deep Sea Creatures You've Never Seen", "youtube.com", "films", 16, 377),
    ("Street Food Tour: Hanoi", "vimeo.com", "films", 31, 702),
]
AUDIO = [
    ("Midnight Drive (Lo-Fi Mix)", "soundcloud.com", "music", 58, 54),
    ("Rainy Window: Ambient Session", "soundcloud.com", "music", 47, 43),
    ("Sunday Morning Jazz Trio", "bandcamp.com", "music", 39, 268),
    ("Science Weekly #142: Life in the Deep Sea", "podcasts.apple.com", "downloads", 44, 61),
    ("Field Recordings: Forest at Dawn", "soundcloud.com", "music", 23, 21),
    ("Synthwave Essentials, Vol. 2", "youtube.com", "music", 64, 88),
]
PALETTES = [("0x2F5BEA", "0xF2547D"), ("0x134E5E", "0x71B280"), ("0xFF5F6D", "0xFFC371"), ("0x0B1026", "0xD76D77"),
            ("0x00C6FF", "0x7F00FF"), ("0x3A1C71", "0xFFAF7B"), ("0x1D4550", "0x86AC83"), ("0x16213E", "0xE94560")]

thumbs = base / "data/thumbs"
thumbs.mkdir(parents=True, exist_ok=True)


def thumb(file_id, i):
    a, b = PALETTES[i % len(PALETTES)]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"gradients=s=640x360:c0={a}:c1={b}:x0=0:y0=0:x1=640:y1=360:seed={i}",
                    "-frames:v", "1", str(thumbs / f"{file_id}.jpg")], check=True)


def add(title, site, kind, target, minutes, mb, days_ago, real_audio=False):
    ext = "mp3" if kind == "audio" else "mp4"
    folder = targets[target]
    path = folder / f"{title.replace('/', '-')}.{ext}"
    if real_audio:  # a short real track, so the player has something to play
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=40", "-f", "lavfi", "-i",
                        "sine=frequency=330:duration=40", "-f", "lavfi", "-i", "anoisesrc=d=40:c=pink:a=0.04",
                        "-filter_complex", "[0][1][2]amix=inputs=3,volume=2,tremolo=f=2:d=0.6", "-b:a", "128k", str(path)], check=True)
    else:
        with open(path, "wb") as f:  # sparse: looks like the real size, takes no space
            f.truncate(int(mb * 1e6))
    created = now - days_ago * DAY - random.randint(0, 20000)
    jid = store.x("INSERT INTO jobs (url, opts, status, title, progress, created, nfiles) VALUES (?,?,?,?,?,?,?)",
                  f"https://{site}/watch/{random.randint(10**6, 10**7)}",
                  json.dumps({"kind": kind, "quality": "1080", "container": "mp4", "audio_format": "mp3", "target": target}),
                  "done", title, 1, created, 1)
    fid = store.x("INSERT INTO files (job_id, path, title, target, size, created, source, duration) VALUES (?,?,?,?,?,?,?,?)",
                  jid, str(path), title, target, int(mb * 1e6), created, site, minutes * 60)
    store.x("UPDATE jobs SET thumb=? WHERE id=?", f"/api/files/{fid}/thumb", jid)
    thumb(fid, fid)
    return jid


# a month of downloads, busier lately, so the chart has a shape
items = [(*v[:2], "video", *v[2:]) for v in VIDEOS] + [(*a[:2], "audio", *a[2:]) for a in AUDIO]
for n in range(34):
    title, site, kind, target, minutes, mb = items[n % len(items)]
    if n >= len(items):
        title = f"{title} (Part {n // len(items) + 1})"
    days = int(29 * (1 - (n / 34) ** 0.6))
    add(title, site, kind, target, minutes, mb * random.uniform(0.7, 1.2), days, real_audio=(title == "Midnight Drive (Lo-Fi Mix)"))

# the queue: finished today, one with its file deleted, one failed, one running, two waiting
for title, site, kind, target, minutes, mb in items[:3]:
    add(title + " (Director's Cut)", site, kind, target, minutes, mb, 0)
gone = add("Old Concert Recording", "youtube.com", "video", "downloads", 70, 900, 0)
os.remove(store.q("SELECT path FROM files WHERE job_id=?", gone)[0]["path"])
store.x("DELETE FROM files WHERE job_id=?", gone)


def job(title, status, site, kind="video", **extra):
    store.x("INSERT INTO jobs (url, opts, status, title, thumb, progress, created, error, item) VALUES (?,?,?,?,?,?,?,?,?)",
            f"https://{site}/watch/{random.randint(10**6, 10**7)}",
            json.dumps({"kind": kind, "quality": "1080", "audio_format": "mp3", "target": "films"}),
            status, title, extra.get("thumb"), extra.get("progress", 0), now, extra.get("error"), extra.get("item"))


job("Members-only Livestream Replay", "error", "youtube.com", thumb="/api/files/5/thumb",
    error="ERROR: [youtube] abc123: Join this channel to get access to members-only content. Sign in to confirm")
job("Synthwave Essentials (Playlist)", "queued", "youtube.com", kind="audio", thumb="/api/files/16/thumb", item="1/24")
job("City Lights at Night, Tokyo", "queued", "vimeo.com", thumb="/api/files/9/thumb")
job("Alpine Lakes: Hiking the Dolomites", "queued", "youtube.com", thumb="/api/files/1/thumb")
print(f"demo data in {base}; start the server, then run with --running")
