# Stash

A clean self-hosted web UI for [yt-dlp](https://github.com/yt-dlp/yt-dlp): paste a link, pick video/audio/quality
(or an exact format, a clip, subtitles, a whole playlist), choose where it goes, watch it download live.

![The download form next to the queue: one job running, two waiting, one that needs a login](docs/screenshots/download.webp)

- **Destinations**: any folder in `MEDIA` (mounted as `/mnt`; new ones can be made from *Settings*), or other
  disks mounted beneath `/mnt` in `compose.yml`. Name them in *Settings* and pick
  one per download (one is the default). *This device* sends the file to your browser and keeps a copy in a
  size-capped cache for the library.
- **Queue**: live progress, cancel at any moment, plain-language errors with the full log one click away,
  re-download for failed or deleted jobs. Three layouts: form fixed, scrolling, or side by side.
- **Library**: fuzzy search, filters by type, destination, date and status, space used per folder, select
  and delete in bulk; play in the browser (a spinning record for audio), save to device, rename.
- **Send to Jellyfin**: a library video becomes a movie or an episode in your Jellyfin library. Title, year and
  episode are guessed from the file name, a TMDB search with posters makes them exact; the file (and its subtitles)
  moves to `/mnt/jellyfin/movies/Title (Year) [tmdbid-…]/…` or `/mnt/jellyfin/shows/…/Season 01/…`, then Jellyfin
  rescans. Subtitles get synced to the audio (ffsubsync), also the ones Jellyfin downloads in the next 15 minutes;
  *Sync subtitles* does it again for any video. Set the Jellyfin URL and the API keys in *Settings*.
- **Statistics**: downloads per day, sources, video vs. audio, space per destination, job outcomes.
- **Backgrounds**: built-in palettes or your own: pattern, colours, grain, an image.
- **Phone**: installable app with a share target (Android: *Share → Stash* queues the link). Installing needs
  HTTPS (reverse proxy, Tailscale) or `localhost`.
- English / Deutsch, optional password, cookies upload, rate limit, extra yt-dlp args, one-click yt-dlp update.

| Library | Statistics |
|---|---|
| ![Library with the filter sidebar and space used per folder](docs/screenshots/library.webp) | ![Statistics: tiles, downloads per day, sources](docs/screenshots/statistics.webp) |
| **Player** | **Backgrounds** |
| ![The audio player: a spinning record and a visualizer](docs/screenshots/player.webp) | ![The background editor](docs/screenshots/backgrounds.webp) |

<p>
  <img src="docs/screenshots/phone-download.webp" width="260" alt="Stash on a phone: the download page" />
  <img src="docs/screenshots/phone-library.webp" width="260" alt="Stash on a phone: the library with filters open" />
</p>

## Run

```sh
docker compose up -d --build
```

Open `http://<host>:8005`. Data (settings, history, cookies, cache) lives in `./data`; `PORT`, `DATA` and
`MEDIA` can be set in `.env` (see `.env.example`).

## Develop

```sh
cd backend && pip install -r requirements.txt && STASH_DATA=../data STASH_ROOT=../mnt python3 app.py
cd web && npm i && npm run dev       # proxies /api to :8005 (API=http://host:port for another server)
python3 backend/test_worker.py       # option → yt-dlp args self-check
python3 backend/test_jellyfin.py     # file name guess → Jellyfin name self-check
```

The screenshots come from a demo instance with made-up downloads. To take them again (needs Chrome, ffmpeg
and the backend's Python packages):

```sh
cd web && npm run build && cd ../scripts && npm i && npm run shots   # → docs/screenshots/*.webp
```

`scripts/demo.py` alone builds such an instance to click around in; its header says how.
