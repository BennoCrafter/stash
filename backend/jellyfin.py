"""Send to Jellyfin: guess what a file is from its name, name it the way Jellyfin wants, tell Jellyfin (and Bazarr)."""

import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request

SUBS = (".srt", ".ass", ".ssa", ".vtt", ".sub", ".idx", ".sup")
# release tags: from the first of these on, the rest of a scene-style name is no title
TAGS = re.compile(r"\b(2160p|1080p|720p|576p|480p|4k|uhd|web[ -]?dl|webrip|bluray|blu-ray|bdrip|brrip|hdtv|dvdrip|remux"
                  r"|[xh] ?26[45]|hevc|proper|repack)\b.*", re.I)
YEAR = re.compile(r"\(?\b((?:19|20)\d\d)\b\)?")
EPISODE = re.compile(r"\bS(\d{1,2}) ?E(\d{1,3})(?!\d)", re.I)


def trim(s):
    return TAGS.sub("", s).strip(" -._,()")


def split_year(s):
    """'Title (2025) - ' -> ('Title', 2025). A year at the very start is part of the title (1917, 2012)."""
    years = [m for m in YEAR.finditer(s) if m.start() > 0]
    if not years:
        return trim(s), None
    return trim(s[:years[-1].start()]), int(years[-1].group(1))


def parse_name(name):
    """A first guess from a file name: {kind, title, year, season, episode, episode_title}."""
    stem = os.path.splitext(name)[0]
    stem = re.sub(r"\]-[\w.]+$", "]", stem)  # [x264]-GROUP: the group goes with the tags
    stem = re.sub(r"\[[^\]]*\]|\{[^}]*\}", " ", stem)
    if " " not in stem.strip():  # scene style: Dexter.Resurrection.2025.S02E01.1080p...
        stem = re.sub(r"[._]", " ", stem)
    stem = re.sub(r"\s+", " ", stem).strip()
    if m := EPISODE.search(stem):
        title, year = split_year(stem[:m.start()])
        return {"kind": "series", "title": title, "year": year, "season": int(m.group(1)), "episode": int(m.group(2)),
                "episode_title": trim(stem[m.end():])}
    title, year = split_year(stem)
    return {"kind": "movie", "title": title, "year": year, "season": None, "episode": None, "episode_title": ""}


def clean(s):
    """Safe as one path part: no slashes or characters Windows/SMB refuse, no leading or trailing dots."""
    s = re.sub(r"\s*:\s*", " - ", str(s or ""))
    s = re.sub(r'[\\/*?"<>|\x00-\x1f]', "", s)
    return re.sub(r"\s+", " ", s).strip(" .")


def number(v, what, low, high):
    try:
        n = int(v)
    except (TypeError, ValueError):
        raise ValueError(f"{what} must be a number")
    if not low <= n <= high:
        raise ValueError(f"{what} must be between {low} and {high}")
    return n


def target_path(d, ext):
    """Where a file goes inside the Jellyfin library, as Jellyfin's naming guide has it:
    movies/Title (Year) [tmdbid-1]/Title (Year).mkv, shows/Title (Year) [tmdbid-1]/Season 01/Title S01E02 - Name.mkv"""
    title = clean(d.get("title"))
    if not title:
        raise ValueError("A title is needed")
    year = d.get("year") and number(d["year"], "Year", 1870, 2200)
    tmdb = d.get("tmdb") and number(d["tmdb"], "TMDB id", 1, 10**9)
    name = title + (f" ({year})" if year else "")
    folder = name + (f" [tmdbid-{tmdb}]" if tmdb else "")
    if d.get("kind") == "movie":
        return f"movies/{folder}/{name}{ext}"
    if d.get("kind") != "series":
        raise ValueError("Pick Movie or Series")
    s, e = number(d.get("season"), "Season", 0, 999), number(d.get("episode"), "Episode", 0, 9999)
    episode = clean(d.get("episode_title"))
    return f"shows/{folder}/Season {s:02}/{title} S{s:02}E{e:02}" + (f" - {episode}" if episode else "") + ext


def sidecars(path):
    """Subtitles next to a video under the same name (Film.srt, Film.en.forced.srt): what follows the name."""
    folder, stem = os.path.split(os.path.splitext(path)[0])
    return [n[len(stem):] for n in sorted(os.listdir(folder or ".")) if n.startswith(stem + ".") and n.lower().endswith(SUBS)]


# ---------- the services around it ----------
def call(url, headers, method="GET"):
    with urllib.request.urlopen(urllib.request.Request(url, method=method, headers=headers), timeout=15) as r:
        body = r.read()
    return json.loads(body) if body else None


def why(service, e):
    """A failed call in plain words."""
    if isinstance(e, urllib.error.HTTPError):
        return f"{service} answered {e.code}" + (": check its API key in Settings." if e.code in (401, 403) else ".")
    return f"{service} is not reachable ({getattr(e, 'reason', e)}). Check its URL in Settings."


def tmdb_search(key, kind, query, year=None):
    params = {"query": query}
    if year:
        params["year" if kind == "movie" else "first_air_date_year"] = year
    headers = {"Accept": "application/json"}
    if key.startswith("eyJ"):  # a v4 read access token rather than a v3 key
        headers["Authorization"] = "Bearer " + key
    else:
        params["api_key"] = key
    url = f"https://api.themoviedb.org/3/search/{'movie' if kind == 'movie' else 'tv'}?" + urllib.parse.urlencode(params)
    return [
        {
            "id": r["id"],
            "title": r.get("title") or r.get("name"),
            "year": int(date[:4]) if (date := r.get("release_date") or r.get("first_air_date")) else None,
            "poster": r.get("poster_path") and "https://image.tmdb.org/t/p/w185" + r["poster_path"],
        }
        for r in call(url, headers).get("results", [])[:12]
    ]


def refresh(url, key):
    """Jellyfin scans all its libraries again (in the background; this returns at once)."""
    call(url.rstrip("/") + "/Library/Refresh", {"Authorization": f'MediaBrowser Token="{key}"'}, "POST")


def bazarr(url, key, kind):
    """Bazarr only knows what Sonarr/Radarr tell it: sync with them, then search missing subtitles (both queued in Bazarr)."""
    tasks = ("update_series", "wanted_search_missing_subtitles_series") if kind == "series" else ("update_movies", "wanted_search_missing_subtitles_movies")
    for task in tasks:
        call(url.rstrip("/") + "/api/system/tasks?taskid=" + task, {"X-API-KEY": key}, "POST")
