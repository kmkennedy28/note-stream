#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

if (( $# )); then
  printf 'Usage: bash scripts/start-local.sh\n' >&2
  exit 2
fi

if (( BASH_VERSINFO[0] < 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] < 3) )); then
  printf 'Run this launcher with Bash 4.3 or newer.\n' >&2
  exit 1
fi

for executable in node npm uv curl; do
  command -v "$executable" >/dev/null || {
    printf 'Install %s before starting NoteStream.\n' "$executable" >&2
    exit 1
  }
done
project_url="$(node --env-file="$root/.env" -e '
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY) {
    console.error("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in .env");
    process.exit(1);
  }
  process.stdout.write(process.env.SUPABASE_URL);
')"
worker_key="$(node --env-file="$root/.env" -p 'process.env.SUPABASE_SERVICE_ROLE_KEY || ""')"
unset SUPABASE_SERVICE_ROLE_KEY SUPABASE_ACCESS_TOKEN

web_port="${NOTESTREAM_WEB_PORT:-5173}"
api_port="${NOTESTREAM_API_PORT:-8000}"
if ! node - "$web_port" "$api_port" <<'JS'
const net = require("node:net");
const ports = process.argv.slice(2).map(Number);
if (ports.some(port => !Number.isInteger(port) || port < 1024 || port > 65535) ||
    new Set(ports).size !== ports.length) {
  console.error("Choose two distinct ports between 1024 and 65535.");
  process.exit(1);
}
Promise.all(ports.map(port => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", reject);
  server.listen(port, "127.0.0.1", () => server.close(resolve));
}))).catch(error => {
  console.error(`Cannot bind ${error.address ?? "127.0.0.1"}:${error.port ?? "?"} (${error.code}). Stop the running instance or choose different ports.`);
  process.exitCode = 1;
});
JS
then
  exit 1
fi

if [[ -n "$worker_key" ]]; then
  if [[ -z "${GTE_SMALL_TOKENIZER_FILE:-}" ]]; then
    cache_dir="${XDG_CACHE_HOME:-$HOME/.cache}/notestream"
    mkdir -p -- "$cache_dir"
    GTE_SMALL_TOKENIZER_FILE="$cache_dir/gte-small-25cdb43-tokenizer.json"
    if [[ ! -s "$GTE_SMALL_TOKENIZER_FILE" ]]; then
      temporary="$(mktemp "$cache_dir/tokenizer.XXXXXX")"
      if ! curl --fail --silent --show-error --location --max-time 60 \
        https://huggingface.co/Supabase/gte-small/resolve/25cdb43c0ac878504200599202926f007c23afbf/tokenizer.json \
        --output "$temporary"; then
        rm -f -- "$temporary"
        exit 1
      fi
      mv -- "$temporary" "$GTE_SMALL_TOKENIZER_FILE"
    fi
  fi
  [[ -s "$GTE_SMALL_TOKENIZER_FILE" ]] || {
    printf 'Tokenizer file is missing or empty.\n' >&2
    exit 1
  }
  GTE_SMALL_TOKENIZER_FILE="$(cd -- "$(dirname -- "$GTE_SMALL_TOKENIZER_FILE")" && pwd)/$(basename -- "$GTE_SMALL_TOKENIZER_FILE")"
  export GTE_SMALL_TOKENIZER_FILE
fi

if [[ ! -x "$root/frontend/node_modules/.bin/vite" ]]; then
  npm --prefix "$root/frontend" ci
fi

pids=()
cleanup() {
  if (( ${#pids[@]} )); then
    kill "${pids[@]}" 2>/dev/null || true
    wait "${pids[@]}" 2>/dev/null || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

export SUPABASE_URL="$project_url"

if [[ -n "$worker_key" ]]; then
  SUPABASE_SERVICE_ROLE_KEY="$worker_key" uv run "$root/scripts/audio_worker.py" &
  pids+=("$!")
  (
    cd -- "$root/Note_Stream_Backend"
    export SUPABASE_SERVICE_ROLE_KEY="$worker_key"
    exec uv run --frozen --with tokenizers==0.22.2 python search_worker.py
  ) &
  pids+=("$!")
else
  printf 'Indexing and transcription paused. Set SUPABASE_SERVICE_ROLE_KEY in .env and restart.\n' >&2
fi

(
  cd -- "$root/Note_Stream_Backend"
  exec uv run --frozen fastapi dev main.py --host 127.0.0.1 --port "$api_port"
) &
pids+=("$!")

(
  cd -- "$root/frontend"
  # Only public settings are needed in the frontend process.
  unset SUPABASE_SERVICE_ROLE_KEY
  export NOTESTREAM_API_PORT="$api_port"
  exec node_modules/.bin/vite --host 127.0.0.1 --port "$web_port" --strictPort
) &
pids+=("$!")

ready=false
for (( attempt=0; attempt<80; attempt++ )); do
  for pid in "${pids[@]}"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      printf 'A NoteStream process failed during startup. See its output above.\n' >&2
      exit 1
    fi
  done
  if curl -fsS --max-time 1 --output /dev/null "http://127.0.0.1:$web_port/" 2>/dev/null &&
     curl -fsS --max-time 1 --output /dev/null "http://127.0.0.1:$api_port/api/health" 2>/dev/null; then
    ready=true
    break
  fi
  sleep .25
done
if [[ "$ready" != true ]]; then
  printf 'The frontend or API did not become ready. See the output above.\n' >&2
  exit 1
fi
printf 'Frontend: http://127.0.0.1:%s\nFastAPI: http://127.0.0.1:%s/docs\nSupabase: %s\n' "$web_port" "$api_port" "$project_url"
if wait -n; then
  printf 'A NoteStream process stopped. Shutting down.\n' >&2
  exit 1
else
  exit "$?"
fi
