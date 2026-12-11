#!/usr/bin/env bash
set -Eeuo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
project_url="https://hioxdshycdueykoplqgy.supabase.co"

if [[ "${1:-}" == "--help" ]]; then
  cat <<'HELP'
Usage: ./scripts/start-local.sh [--keyword-only | --hybrid]

Starts the current frontend, local FastAPI, and hybrid indexing by default.
The existing OpenAI conversion worker also starts when OPENAI_API_KEY is set.
--keyword-only disables hybrid search and indexing. --hybrid selects the default.

Frontend auth: set VITE_SUPABASE_PUBLISHABLE_KEY or use frontend/.env.local.
Search worker: export SUPABASE_SERVICE_ROLE_KEY or sign in to the Supabase CLI.
Optional: set NOTESTREAM_WEB_PORT or NOTESTREAM_API_PORT (defaults: 5173 and 8000).
Optional: export GTE_SMALL_TOKENIZER_FILE to use an existing tokenizer file.

Hybrid mode requires the search migrations and Edge Functions on the hosted
Supabase project. This script does not deploy or run backfill.
HELP
  exit 0
fi

if (( BASH_VERSINFO[0] < 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] < 3) )); then
  printf 'Run this launcher with Bash 4.3 or newer.\n' >&2
  exit 1
fi

mode=hybrid
case "${1:-}" in
  "") ;;
  --keyword-only) mode=keyword ;;
  --hybrid) mode=hybrid ;;
  *) printf 'Unknown option: %s\n' "$1" >&2; exit 2 ;;
esac
if (( $# > 1 )); then
  printf 'Pass at most one option. See --help.\n' >&2
  exit 2
fi

for executable in node npm uv curl; do
  command -v "$executable" >/dev/null || {
    printf 'Install %s before starting NoteStream.\n' "$executable" >&2
    exit 1
  }
done
if [[ -z "${VITE_SUPABASE_PUBLISHABLE_KEY:-}" ]] &&
   ! grep -Eq '^[[:space:]]*VITE_SUPABASE_PUBLISHABLE_KEY[[:space:]]*=[[:space:]]*[^[:space:]]' \
     "$root/frontend/.env.local" "$root/frontend/.env" 2>/dev/null; then
  printf 'Set VITE_SUPABASE_PUBLISHABLE_KEY or add it to frontend/.env.local.\n' >&2
  exit 1
fi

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

hybrid=false
if [[ "$mode" == hybrid ]]; then
  status="$(curl --silent --show-error --max-time 8 --output /dev/null --write-out '%{http_code}' \
    --request OPTIONS "$project_url/functions/v1/hybrid-search")" || status=unreachable
  if [[ "$status" != 204 ]]; then
    printf 'Hosted hybrid search is unavailable (HTTP %s). Verify the Supabase search functions first.\n' "$status" >&2
    exit 1
  fi
  hybrid=true
fi

if [[ "$hybrid" == true || -n "${OPENAI_API_KEY:-}" ]]; then
  if [[ -z "${SUPABASE_SERVICE_ROLE_KEY:-}" ]]; then
    supabase_cli="$(command -v supabase || true)"
    bundled_cli="$root/Note_Stream_Backend/node_modules/.bin/supabase"
    if [[ -z "$supabase_cli" && -x "$bundled_cli" ]]; then
      supabase_cli="$bundled_cli"
    fi
    if [[ -n "$supabase_cli" ]]; then
      # Capture the key directly into this process. Keep it out of stdout and files.
      SUPABASE_SERVICE_ROLE_KEY="$(
        "$supabase_cli" projects api-keys --project-ref hioxdshycdueykoplqgy -o json 2>/dev/null |
          node -e '
            const data = JSON.parse(require("fs").readFileSync(0, "utf8"));
            const key = data.find(row => row.name === "service_role")?.api_key;
            if (!key) process.exit(1);
            process.stdout.write(key);
          ' 2>/dev/null
      )" || SUPABASE_SERVICE_ROLE_KEY=""
    fi
  fi
  if [[ -z "${SUPABASE_SERVICE_ROLE_KEY:-}" ]]; then
    printf 'Export SUPABASE_SERVICE_ROLE_KEY or sign in to the Supabase CLI before starting workers.\n' >&2
    exit 1
  fi
  export SUPABASE_SERVICE_ROLE_KEY
fi

if [[ "$hybrid" == true ]]; then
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

(
  cd -- "$root/Note_Stream_Backend"
  exec uv run --frozen fastapi dev main.py --host 127.0.0.1 --port "$api_port"
) &
pids+=("$!")

if [[ "$hybrid" == true ]]; then
  (
    cd -- "$root/Note_Stream_Backend"
    exec uv run --frozen --with tokenizers==0.22.2 python search_worker.py
  ) &
  pids+=("$!")
fi

if [[ -n "${OPENAI_API_KEY:-}" ]]; then
  (
    cd -- "$root/Note_Stream_Backend"
    exec uv run --frozen python conversion_worker.py
  ) &
  pids+=("$!")
fi

(
  cd -- "$root/frontend"
  # Only public settings are needed in the frontend process.
  unset SUPABASE_SERVICE_ROLE_KEY OPENAI_API_KEY
  export NOTESTREAM_API_PORT="$api_port"
  export VITE_SUPABASE_URL="$project_url" VITE_HYBRID_SEARCH_ENABLED="$hybrid"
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
     curl -fsS --max-time 1 --output /dev/null "http://127.0.0.1:$api_port/" 2>/dev/null; then
    ready=true
    break
  fi
  sleep .25
done
if [[ "$ready" != true ]]; then
  printf 'The frontend or API did not become ready. See the output above.\n' >&2
  exit 1
fi
printf 'Frontend: http://127.0.0.1:%s\nFastAPI: http://127.0.0.1:%s\nSupabase: %s\n' "$web_port" "$api_port" "$project_url"
if [[ -z "${OPENAI_API_KEY:-}" ]]; then
  printf 'OpenAI conversion worker is disabled. Set OPENAI_API_KEY for its narration and translation actions.\n'
fi
if wait -n; then
  printf 'A NoteStream process stopped. Shutting down.\n' >&2
  exit 1
else
  exit "$?"
fi
