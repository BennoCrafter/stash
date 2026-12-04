"""Run: python3 backend/test_worker.py (checks the UI-options → yt-dlp mapping)."""
import os
import tempfile

os.environ["STASH_DATA"] = tempfile.mkdtemp()
import yt_dlp

import dl
import store
import worker

s = store.get_settings()
parse = lambda o: yt_dlp.parse_options(worker.build_args(o, s, "/x")).ydl_opts
pp_keys = lambda opts: [p["key"] for p in opts["postprocessors"]]

v = parse({"kind": "video", "quality": "720", "container": "mkv", "subs": True})
assert v["format"] == "bv*[height<=720]+ba/b[height<=720]/bv*+ba/b/ba/b*" and v["merge_output_format"] == "mkv"
assert "FFmpegEmbedSubtitle" in pp_keys(v) and v["noplaylist"]

a = parse({"kind": "audio", "audio_format": "opus", "audio_quality": "192K"})
assert next(p for p in a["postprocessors"] if p["key"] == "FFmpegExtractAudio")["preferredquality"] == "192"
assert a["format"] == "ba/b" and "FFmpegExtractAudio" in pp_keys(a) and "EmbedThumbnail" in pp_keys(a)

p = parse({"kind": "video", "quality": "best", "playlist": True, "items": "1-3", "clip_start": "1:00", "clip_end": "2:00"})
assert p["playlist_items"] == "1-3" and not p.get("noplaylist") and p["download_ranges"] and p["force_keyframes_at_cuts"]
assert p["outtmpl"]["default"].startswith("%(playlist_title)s/") and "(clip " in p["outtmpl"]["default"]

assert parse({"kind": "format", "format_id": "137+ba/137"})["format"] == "137+ba/137"
assert store.inside_root("/mnt/../etc") is None
# progress: a 300-byte video then a 100-byte audio stream, in item 2 of 4
parts = [{"format_id": "v", "filesize": 300}, {"format_id": "a", "filesize": 100}]
tick = lambda fid, done, **i: dl.overall({"status": "downloading", "downloaded_bytes": done, "total_bytes": 100 if fid == "a" else 300,
                                               "info_dict": {"format_id": fid, "requested_formats": parts, **i}})
assert tick("v", 150) == 0.375 and tick("a", 50) == 0.875
assert tick("a", 100, n_entries=4, playlist_index=2) == 0.5
assert dl.overall({"status": "finished", "info_dict": {}}) == 1

# jobs cleared from the queue keep counting in the statistics; queued ones stay put
for st in ("done", "done", "error", "queued"):
    store.x("INSERT INTO jobs (status) VALUES (?)", st)
store.forget_jobs("1")
store.forget_jobs("1")
assert {r["status"]: r["n"] for r in store.q("SELECT * FROM tally")} == {"done": 2, "error": 1}
assert [r["status"] for r in store.q("SELECT status FROM jobs")] == ["queued"]

# a file arriving where a removed one used to be takes over its path; the stale entry goes
old = store.x("INSERT INTO files (path) VALUES ('/mnt/x/a.mp4')")
new = store.x("INSERT INTO files (path) VALUES ('/mnt/y/a.mp4')")
store.x("UPDATE files SET path='/mnt/x/a.mp4' WHERE id=?", new)
store.take_path("/mnt/x/a.mp4", new)
assert [r["id"] for r in store.q("SELECT id FROM files WHERE path='/mnt/x/a.mp4'")] == [new]
print("ok")
