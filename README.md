# Stash

A clean self-hosted web UI for [yt-dlp](https://github.com/yt-dlp/yt-dlp): paste a link, pick video/audio/quality
(or an exact format, a clip, subtitles, a whole playlist), choose where it goes, watch it download live.

- **Destinations**: mount host folders under `/mnt` in `compose.yml`, then name them in *Settings* and pick
  one per download (one is the default). *This device* sends the file to your browser and keeps a copy in a
  size-capped cache for the library.
- **Library**: recent downloads, play in the browser, save to device, rename, delete.
- **Phone**: installable app with a share target (Android: *Share → Stash* queues the link). Installing needs
  HTTPS (reverse proxy, Tailscale) or `localhost`.
- English / Deutsch, optional password, cookies upload, rate limit, extra yt-dlp args, one-click yt-dlp update.

## Run

```sh
docker compose up -d --build
```

Open `http://<host>:8005`. Data (settings, history, cookies, cache) lives in `./data`.

## Develop

```sh
cd backend && pip install -r requirements.txt && STASH_DATA=../data STASH_ROOT=../mnt python3 app.py
cd web && npm i && npm run dev       # proxies /api to :8005
python3 backend/test_worker.py       # option → yt-dlp args self-check
```
