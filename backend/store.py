"""Settings (JSON) and the job/file history (SQLite), all under DATA."""

import hashlib
import json
import os
import sqlite3
import threading
import time
from pathlib import Path

DATA = Path(os.environ.get("STASH_DATA", "data")).resolve()
# Every folder mounted under ROOT can become a download target.
ROOT = Path(os.environ.get("STASH_ROOT", "/mnt")).resolve()
CACHE = DATA / "cache"
COOKIES = DATA / "cookies.txt"
DATA.mkdir(parents=True, exist_ok=True)
CACHE.mkdir(exist_ok=True)

DEFAULTS = {
    "targets": [{"id": "downloads", "name": "Downloads", "path": str(ROOT / "downloads")}],
    "default_target": "downloads",
    "preset": {"kind": "video", "quality": "1080", "container": "mp4", "audio_format": "mp3"},
    "template": "%(title)s [%(id)s].%(ext)s",
    "sub_langs": "en,de",
    "concurrency": 2,
    "rate_limit": "",
    "extra_args": "",
    "cache_gb": 20,
    "password": "",  # sha256 hex, empty = no login
}

_settings_file = DATA / "settings.json"
_lock = threading.Lock()


def get_settings():
    try:
        saved = json.loads(_settings_file.read_text())
    except (FileNotFoundError, ValueError):
        saved = {}
    return {**DEFAULTS, **saved}


def save_settings(patch):
    with _lock:
        s = {**get_settings(), **patch}
        tmp = _settings_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(s, indent=2))
        tmp.replace(_settings_file)  # atomic, a crash never leaves half a file
        return s


def hash_password(pw):
    return hashlib.sha256(pw.encode()).hexdigest() if pw else ""


def inside_root(path):
    """Resolved path if it lies inside ROOT, else None (blocks ../ escapes and symlinks out)."""
    p = Path(path).resolve()
    return p if p == ROOT or ROOT in p.parents else None


db = sqlite3.connect(DATA / "stash.db", check_same_thread=False, isolation_level=None)
db.row_factory = sqlite3.Row
db_lock = threading.Lock()
db.executescript("""
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, url TEXT, opts TEXT, status TEXT, title TEXT, thumb TEXT,
  progress REAL DEFAULT 0, speed REAL, eta INTEGER, item TEXT, error TEXT, created REAL
);
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY, job_id INTEGER, path TEXT, title TEXT, thumb TEXT,
  target TEXT, size INTEGER, created REAL
);
""")
# Downloads cut off by a restart start over.
db.execute("UPDATE jobs SET status='queued', progress=0 WHERE status='running'")


def q(sql, *args):
    with db_lock:
        return [dict(r) for r in db.execute(sql, args)]


def x(sql, *args):
    with db_lock:
        return db.execute(sql, args).lastrowid


def job_dict(j):
    j["opts"] = json.loads(j["opts"])
    j["files"] = q("SELECT id, path, size FROM files WHERE job_id=?", j["id"])
    return j


def get_job(job_id):
    rows = q("SELECT * FROM jobs WHERE id=?", job_id)
    return job_dict(rows[0]) if rows else None


def file_dict(f):
    f["name"] = os.path.basename(f["path"])
    f["exists"] = os.path.exists(f["path"])
    return f


def evict_cache():
    """Drop the oldest cached files until the cache fits its size cap; history rows stay."""
    cap = float(get_settings()["cache_gb"]) * 1e9
    files = q("SELECT * FROM files WHERE target='device' ORDER BY created")
    total = sum(f["size"] or 0 for f in files if os.path.exists(f["path"]))
    for f in files:
        if total <= cap:
            break
        if os.path.exists(f["path"]):
            os.remove(f["path"])
            total -= f["size"] or 0


def now():
    return time.time()
