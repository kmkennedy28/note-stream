FROM node:24-alpine AS frontend
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/public/ ./public/
COPY frontend/src/ ./src/
RUN --mount=type=secret,id=env,target=/build/.env,required=true \
    node --env-file=/build/.env -e 'if (!process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY) throw Error("Missing public Supabase settings in .env"); require("fs").writeFileSync("/build/url",process.env.SUPABASE_URL)' && npm run build

FROM ghcr.io/astral-sh/uv:0.11 AS uv

FROM python:3.13-alpine
WORKDIR /app
RUN apk add --no-cache \
    bubblewrap ffmpeg font-liberation libreoffice-calc libreoffice-impress libreoffice-writer util-linux \
    && command -v prlimit && command -v libreoffice && command -v bwrap
COPY --from=uv /uv /usr/local/bin/uv
COPY Note_Stream_Backend/pyproject.toml Note_Stream_Backend/uv.lock ./
RUN uv sync --no-cache --locked --no-dev
COPY Note_Stream_Backend/main.py Note_Stream_Backend/material_previews.py ./
COPY scripts/docker-app.py ./docker_app.py
COPY --from=frontend /build/url ./supabase-url
COPY --from=frontend /build/frontend/dist ./static

ENV HOME=/tmp
USER 10001:10001
EXPOSE 8000
CMD ["/app/.venv/bin/uvicorn", "docker_app:app", "--host", "0.0.0.0", "--port", "8000"]
