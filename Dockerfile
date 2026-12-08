FROM node:22-alpine AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM python:3.13-alpine
# ffmpeg: merging, audio extraction, clips, embedding, subtitle sync (ffsubsync); deno: yt-dlp needs a JS runtime for YouTube
RUN apk add --no-cache ffmpeg deno
WORKDIR /app
COPY backend/requirements.txt backend/
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/ backend/
COPY --from=web /web/dist web/dist
ENV STASH_DATA=/app/data STASH_ROOT=/mnt PORT=80
EXPOSE 80
CMD ["python3", "backend/app.py"]
