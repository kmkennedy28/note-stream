# Run NoteStream locally

The database and Storage remain hosted in Supabase; the local processes connect
to that project. On Windows, use WSL2 with Ubuntu and run the commands below in
the Ubuntu terminal, not PowerShell. From a fresh Ubuntu installation:

```bash
sudo apt update
sudo apt install -y ca-certificates curl git util-linux libreoffice-writer libreoffice-impress
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 24
curl -LsSf https://astral.sh/uv/install.sh | sh
source "$HOME/.local/bin/env"
uv python install 3.13
```

Clone the repository somewhere accessible from WSL. Replace the example path
with the location of your own clone:

```bash
cd /path/to/your/clone/backend/NoteStream
```

If Bash reports `set: pipefail: invalid option name`, the launcher has Windows
line endings. Convert it once with `sed -i 's/\r$//' scripts/start-local.sh`.
The repository's `.gitattributes` keeps this script in Unix line-ending format
for future checkouts.

## Run the app

Hybrid search requires all database migrations applied to the configured
Supabase project and the `hybrid-search` and `search-embed` Edge Functions
deployed there. Confirm the URL in `.env` is the same
project where migrations and functions are installed.

Copy `.env.example` to `.env` if missing. Set `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY`. To run workers, add `SUPABASE_SERVICE_ROLE_KEY`.
Skip this step to search existing indexed files without running workers.

```bash
npm install --prefix Note_Stream_Backend
Note_Stream_Backend/node_modules/.bin/supabase login
```

Start the app with hybrid search.

```bash
bash scripts/start-local.sh
```

Open <http://127.0.0.1:5173>. Press Ctrl+C to stop the app.

When workers start, the launcher downloads
the pinned GTE-small tokenizer into `~/.cache/notestream/`. LibreOffice Writer,
Impress, and `util-linux` (`unshare`) are installed separately above and are
needed for Office-file extraction and its isolation. PDF text extraction uses
the Python dependencies managed by `uv`. The worker indexes selectable text;
image-only/scanned text needs OCR, which is not included.

Keep the hybrid launcher running to process new files as they become ready.
To index already-ready files, open a **second WSL terminal** and queue them
with the backfill command. Backfill needs the same project URL and service-role
key, but does not require the tokenizer:

```bash
cd /path/to/your/clone/backend/NoteStream/Note_Stream_Backend
uv run --env-file ../.env python search_worker.py --backfill --batch-size 50
```

The command reports a cursor. For accounts with more than 50 files, repeat
using `--after "$CURSOR"` with the cursor returned by the prior batch. Never
put the service-role key in frontend settings, source files, or chat.

## Run NoteStream with Docker

With Docker running, run `./scripts/start-docker.sh` from `backend/NoteStream`.
Open <http://127.0.0.1:5173> once the server starts. Press Ctrl+C to stop.
Set `NOTESTREAM_WEB_PORT=8080` before running the script to use a different port.

The container serves React and FastAPI on the same port and uses the team's
hosted Supabase project for hybrid search. Run indexing and transcription
workers separately on the host. FastAPI's health endpoint is
available at `/api/health`. Preview conversion depends on Docker allowing
Bubblewrap to create its nested sandbox.

## Local audio and video transcription

Run `./scripts/start-local.sh` on a trusted backend machine with
`SUPABASE_SERVICE_ROLE_KEY` in `.env`.
The worker processes all queued audio and video in the configured project, across accounts.
Without credentials, hybrid search still starts and recordings stay queued.
After applying earlier migrations, apply
`supabase/migrations/20261221000000_local_transcription.sql` before starting
the worker. This requeues in-progress transcription jobs and retires the old
provider RPCs. Disable the deployed `transcribe-media` and
`transcription-callback` functions when switching over.

The first launch uses uv to install an isolated Python 3.13 environment and
downloads the English faster-whisper base.en model. CPU inference uses INT8,
four threads and one recording at a time. No speech API key is needed.
Supabase still stores private recordings and searchable transcripts.

For Docker, run the worker separately on the host from backend/NoteStream
using the same environment file.

```sh
uv run --env-file .env scripts/audio_worker.py
```

Upload a spoken English WAV, MP3 or MP4 up to 25 MB and open Original transcript
on Home. Failed jobs can be retried there. The worker reclaims expired jobs.
