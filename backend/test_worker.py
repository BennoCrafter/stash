"""Run: python3 backend/test_worker.py (checks the UI-options → yt-dlp mapping)."""
import os
import tempfile

os.environ["STASH_DATA"] = tempfile.mkdtemp()
import yt_dlp

import store
import worker

s = store.get_settings()
parse = lambda o: yt_dlp.parse_options(worker.build_args(o, s, "/x")).ydl_opts
pp_keys = lambda opts: [p["key"] for p in opts["postprocessors"]]

v = parse({"kind": "video", "quality": "720", "container": "mkv", "subs": True})
assert v["format"] == "bv*[height<=720]+ba/b[height<=720]" and v["merge_output_format"] == "mkv"
assert "FFmpegEmbedSubtitle" in pp_keys(v) and v["noplaylist"]

a = parse({"kind": "audio", "audio_format": "opus"})
assert a["format"] == "ba/b" and "FFmpegExtractAudio" in pp_keys(a) and "EmbedThumbnail" in pp_keys(a)

p = parse({"kind": "video", "quality": "best", "playlist": True, "items": "1-3", "clip_start": "1:00", "clip_end": "2:00"})
assert p["playlist_items"] == "1-3" and not p.get("noplaylist") and p["download_ranges"] and p["force_keyframes_at_cuts"]
assert p["outtmpl"]["default"].startswith("%(playlist_title)s/") and "(clip " in p["outtmpl"]["default"]

assert parse({"kind": "format", "format_id": "137+ba/137"})["format"] == "137+ba/137"
assert store.inside_root("/mnt/../etc") is None
print("ok")
