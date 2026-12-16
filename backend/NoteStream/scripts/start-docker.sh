#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
port="${NOTESTREAM_WEB_PORT:-5173}"

if [[ "${1:-}" == --help ]]; then
    printf 'Usage: %s\nBuilds and runs NoteStream. Set NOTESTREAM_WEB_PORT to change the host port (default 5173).\n' "$0"
    exit 0
fi
if (( $# )); then
    printf 'Unexpected argument. See --help.\n' >&2
    exit 2
fi
if ! command -v docker >/dev/null; then
    printf 'Install Docker before running NoteStream.\n' >&2
    exit 1
fi
if [[ ! "$port" =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
    printf 'NOTESTREAM_WEB_PORT must be an integer from 1 to 65535.\n' >&2
    exit 2
fi

docker build --secret "id=env,src=$root/.env" --no-cache-filter frontend --tag notestream:local "$root"
printf 'Open http://127.0.0.1:%s once the server starts. Press Ctrl+C to stop.\n' "$port"
exec docker run --rm --init --publish "127.0.0.1:$port:8000" notestream:local
