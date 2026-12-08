"""Run: python3 backend/test_jellyfin.py (checks the file name guess and the Jellyfin names built from it)."""
import os
import tempfile

import jellyfin

p = jellyfin.parse_name("Dexter - Resurrection (2025) - S02E01 - Risky Business [WEBDL-1080p][EAC3 5.1][x264]-NORViNE.mkv")
assert p == {"kind": "series", "title": "Dexter - Resurrection", "year": 2025, "season": 2, "episode": 1, "episode_title": "Risky Business"}, p
p = jellyfin.parse_name("Dexter.Resurrection.2025.S02E01.Risky.Business.1080p.WEB.h264-GRP.mkv")
assert (p["title"], p["year"], p["season"], p["episode"], p["episode_title"]) == ("Dexter Resurrection", 2025, 2, 1, "Risky Business"), p
p = jellyfin.parse_name("The Office S03E10.mp4")
assert (p["kind"], p["title"], p["year"], p["episode_title"]) == ("series", "The Office", None, ""), p

assert jellyfin.parse_name("Arrival (2016).mkv") == {"kind": "movie", "title": "Arrival", "year": 2016, "season": None, "episode": None, "episode_title": ""}
p = jellyfin.parse_name("Blade.Runner.2049.2017.2160p.UHD.BluRay.x265-GRP.mkv")
assert (p["kind"], p["title"], p["year"]) == ("movie", "Blade Runner 2049", 2017), p
assert jellyfin.parse_name("1917 (2019) [Bluray-1080p].mkv")["title"] == "1917"
assert jellyfin.parse_name("Some talk [dQw4w9WgXcQ].mp4")["title"] == "Some talk"  # stash's own yt-dlp names

show = {"kind": "series", "title": "Dexter: Resurrection", "year": 2025, "tmdb": 259909, "season": 2, "episode": 1, "episode_title": "Risky Business"}
assert jellyfin.target_path(show, ".mkv") == "shows/Dexter - Resurrection (2025) [tmdbid-259909]/Season 02/Dexter - Resurrection S02E01 - Risky Business.mkv"
assert jellyfin.target_path({**show, "episode_title": "", "tmdb": None}, ".mkv") == "shows/Dexter - Resurrection (2025)/Season 02/Dexter - Resurrection S02E01.mkv"
movie = {"kind": "movie", "title": "Arrival", "year": "2016", "tmdb": "329865"}
assert jellyfin.target_path(movie, ".mkv") == "movies/Arrival (2016) [tmdbid-329865]/Arrival (2016).mkv"
assert jellyfin.target_path({"kind": "movie", "title": "../AC/DC?"}, ".mp4") == "movies/ACDC/ACDC.mp4"  # never leaves its folder
for bad in ({**movie, "title": " .. "}, {**movie, "year": "soon"}, {**show, "season": None}, {**movie, "kind": "music"}):
    try:
        jellyfin.target_path(bad, ".mkv")
        raise AssertionError(bad)
    except ValueError:
        pass

d = tempfile.mkdtemp()
for n in ("Film.mkv", "Film.srt", "Film.en.forced.srt", "Film.nfo", "Film 2.srt", "Film.en.vtt"):
    open(os.path.join(d, n), "w").close()
assert jellyfin.sidecars(os.path.join(d, "Film.mkv")) == [".en.forced.srt", ".en.vtt", ".srt"]

# watching for Jellyfin's downloads: only new text subtitles of this video, once they stop changing
import subsync

video = os.path.join(d, "Film.mkv")
done = set(jellyfin.sidecars(video))  # there before: synced right away, not again
assert subsync.ready(video, done, {}) == ([], {})
for n, text in (("Film.deu.srt", "1"), ("Film.en.srt", ""), ("Film.de.sup", "1"), ("Other.deu.srt", "1")):
    open(os.path.join(d, n), "w").write(text)
new, last = subsync.ready(video, done, {})
assert new == [] and sorted(last) == [".deu.srt", ".en.srt"]  # first sight: may still be written
new, last = subsync.ready(video, done, last)
assert new == [".deu.srt"]  # unchanged since; the empty one waits for content
open(os.path.join(d, "Film.en.srt"), "w").write("1")
new, last = subsync.ready(video, done | {".deu.srt"}, last)
assert new == [] and list(last) == [".en.srt"]  # it just changed
assert subsync.ready(video, done | {".deu.srt"}, last)[0] == [".en.srt"]
print("ok")

# internal disk first, the overflow disk once the internal one would drop below the minimum
space = {"/mnt/jellyfin": 150, "/mnt/jellyfin-ext": 3000}
libs = ["/mnt/jellyfin", "/mnt/jellyfin-ext"]
assert jellyfin.pick_library("/mnt/downloads/a.mkv", 10, libs, space.get, 100) == "/mnt/jellyfin"
assert jellyfin.pick_library("/mnt/downloads/a.mkv", 60, libs, space.get, 100) == "/mnt/jellyfin-ext"
assert jellyfin.pick_library("/mnt/jellyfin-ext/shows/x.mkv", 10, libs, space.get, 100) == "/mnt/jellyfin-ext"
assert jellyfin.pick_library("/mnt/downloads/a.mkv", 60, ["/mnt/jellyfin"], space.get, 100) == "/mnt/jellyfin"
