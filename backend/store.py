"""Settings (JSON) and the job/file history (SQLite), all under DATA."""

import hashlib
import json
import os
import sqlite3
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

DATA = Path(os.environ.get("STASH_DATA", "data")).resolve()
# Every folder mounted under ROOT can become a download target (only mounted ones: see mounted()).
ROOT = Path(os.environ.get("STASH_ROOT", "/mnt")).resolve()
CACHE = DATA / "cache"
COOKIES = DATA / "cookies.txt"
BACKGROUNDS = DATA / "backgrounds"
DATA.mkdir(parents=True, exist_ok=True)
CACHE.mkdir(exist_ok=True)
BACKGROUNDS.mkdir(exist_ok=True)

# Plain settings: add one here and it shows up on the settings page, saved and validated, nothing else to touch.
# label/hint/placeholder are [English, German].
FIELDS = [
    {"section": "general", "key": "template", "type": "text", "default": "%(title)s [%(id)s].%(ext)s", "mono": True, "wide": True,
     "label": ["Filename template", "Dateinamen-Vorlage"],
     "hint": ["yt-dlp output template, e.g. %(uploader)s/%(title)s.%(ext)s", "yt-dlp-Vorlage, z. B. %(uploader)s/%(title)s.%(ext)s"]},
    {"section": "general", "key": "sub_langs", "type": "text", "default": "en,de", "placeholder": "en,de",
     "label": ["Subtitle languages", "Untertitel-Sprachen"]},
    {"section": "limits", "key": "concurrency", "type": "number", "default": 2, "min": 1, "max": 8,
     "label": ["Downloads at once", "Gleichzeitige Downloads"]},
    {"section": "limits", "key": "rate_limit", "type": "text", "default": "",
     "label": ["Rate limit", "Bandbreite"], "placeholder": ["e.g. 5M, empty = none", "z. B. 5M, leer = keins"]},
    {"section": "limits", "key": "cache_gb", "type": "number", "default": 20, "min": 0, "max": 10000,
     "label": ["Device cache (GB)", "Geräte-Cache (GB)"],
     "hint": ["Files sent to a device stay here for the library; the oldest go first.",
              "An Geräte gesendete Dateien bleiben hier für die Bibliothek; die ältesten fliegen zuerst raus."]},
    {"section": "advanced", "key": "extra_args", "type": "text", "default": "", "mono": True, "wide": True,
     "placeholder": "--sponsorblock-remove sponsor", "label": ["Extra yt-dlp arguments", "Zusätzliche yt-dlp-Argumente"]},
    # secret: the browser only ever learns that one is set (app.py public_settings)
    {"section": "jellyfin", "key": "jellyfin_url", "type": "text", "default": "", "placeholder": "http://host.docker.internal:8096",
     "label": ["Jellyfin URL", "Jellyfin-URL"]},
    {"section": "jellyfin", "key": "jellyfin_key", "type": "text", "default": "", "secret": True,
     "label": ["Jellyfin API key", "Jellyfin-API-Schlüssel"],
     "hint": ["Jellyfin → Dashboard → API Keys", "Jellyfin → Dashboard → API-Schlüssel"]},
    {"section": "jellyfin", "key": "tmdb_key", "type": "text", "default": "", "secret": True,
     "label": ["TMDB API key", "TMDB-API-Schlüssel"],
     "hint": ["For looking up titles: themoviedb.org → Settings → API", "Zum Nachschlagen von Titeln: themoviedb.org → Einstellungen → API"]},
    {"section": "jellyfin", "key": "bazarr_url", "type": "text", "default": "", "placeholder": "optional",
     "label": ["Bazarr URL", "Bazarr-URL"]},
    {"section": "jellyfin", "key": "bazarr_key", "type": "text", "default": "", "secret": True,
     "label": ["Bazarr API key", "Bazarr-API-Schlüssel"],
     "hint": ["Optional: Bazarr then looks for subtitles", "Optional: Bazarr sucht dann Untertitel"]},
]
# Jellyfin's library, with movies/ and shows/ in it
JELLYFIN = ROOT / "jellyfin"

DEFAULTS = {
    "targets": [{"id": "downloads", "name": "Downloads", "path": str(ROOT / "downloads")}],
    "default_target": "downloads",
    "preset": {"kind": "video", "quality": "1080", "container": "mp4", "audio_format": "mp3", "audio_quality": "0"},
    "password": "",  # sha256 hex, empty = no login
    "background": {"selected": "preset-sage", "list": []},  # web/src/background.jsx
    "layout": "split",  # start page: split | fixed | scroll (Settings.jsx)
    **{f["key"]: f["default"] for f in FIELDS},
}


def clean(key, value):
    """Coerce a plain field's value to its type and range."""
    f = next((f for f in FIELDS if f["key"] == key), None)
    if f and f["type"] == "number":
        try:
            value = float(value)
        except (TypeError, ValueError):
            value = f["default"]
        value = min(max(value, f.get("min", value)), f.get("max", value))
        value = int(value) if value == int(value) else value
    elif f and f["type"] == "text":
        value = str(value or "")
    return value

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


def mounted(path):
    """False for a folder that would only live inside the Docker container: the next rebuild wipes it."""
    if not os.path.exists("/.dockerenv"):
        return True
    p = Path(path)
    while not p.exists():
        p = p.parent
    return p.stat().st_dev != os.stat("/").st_dev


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
-- outcomes of jobs removed from the queue, so the statistics keep them
CREATE TABLE IF NOT EXISTS tally (status TEXT PRIMARY KEY, n INTEGER);
""")
# Downloads cut off by a restart start over.
db.execute("UPDATE jobs SET status='queued', progress=0 WHERE status='running'")


def q(sql, *args):
    with db_lock:
        return [dict(r) for r in db.execute(sql, args)]


def x(sql, *args):
    with db_lock:
        return db.execute(sql, args).lastrowid


def forget_jobs(where, *args):
    """Deletes finished jobs matching `where`, adding their outcomes to the tally first."""
    where += " AND status NOT IN ('running','queued')"
    with db_lock:
        db.execute("BEGIN")
        try:
            db.execute(f"INSERT INTO tally SELECT status, COUNT(*) FROM jobs WHERE {where} GROUP BY status "
                       "ON CONFLICT(status) DO UPDATE SET n = n + excluded.n", args)
            db.execute(f"DELETE FROM jobs WHERE {where}", args)
            db.execute("COMMIT")
        except Exception:
            db.execute("ROLLBACK")
            raise


def take_path(path, file_id):
    """`file_id` now owns `path`: drop older entries for it, or deleting one of those would delete this file."""
    x("DELETE FROM files WHERE path=? AND id!=?", path, file_id)


def job_dict(j):
    j["opts"] = json.loads(j["opts"])
    j["files"] = [f for f in q("SELECT id, path, size FROM files WHERE job_id=?", j["id"]) if os.path.exists(f["path"])]
    # how many of the job's files are gone (deleted in the library, dropped from the cache);
    # jobs from before nfiles existed count as one file
    total = j.get("nfiles") or (1 if j["status"] == "done" else 0)
    j["missing"] = max(total - len(j["files"]), 0) if j["status"] == "done" else 0
    j["nfiles"] = total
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


def site(url):
    """youtube.com, soundcloud.com, ...: where a download came from, for the statistics."""
    host = urlparse(url or "").hostname or ""
    host = host.removeprefix("www.").removeprefix("m.").removeprefix("music.")
    return {"youtu.be": "youtube.com"}.get(host, host) or None


def now():
    return time.time()


# columns added after the first release
_columns = [r["name"] for r in q("PRAGMA table_info(jobs)")]
if "log" not in _columns:
    x("ALTER TABLE jobs ADD COLUMN log TEXT")
if "nfiles" not in _columns:
    x("ALTER TABLE jobs ADD COLUMN nfiles INTEGER")
    # finished jobs from before: as many files as they still list
    x("UPDATE jobs SET nfiles=(SELECT COUNT(*) FROM files WHERE files.job_id=jobs.id) WHERE status='done'")

_file_columns = [r["name"] for r in q("PRAGMA table_info(files)")]
if "source" not in _file_columns:
    x("ALTER TABLE files ADD COLUMN source TEXT")
    x("ALTER TABLE files ADD COLUMN duration REAL")
    # files from before: the site from their job's link, where the job is still there
    for f in q("SELECT files.id, jobs.url FROM files JOIN jobs ON jobs.id = files.job_id"):
        x("UPDATE files SET source=? WHERE id=?", site(f["url"]), f["id"])
