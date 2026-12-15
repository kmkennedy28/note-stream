# Note Stream

Note Stream is a searchable workspace for class notes, lecture slides, documents,
and recordings. Organize files into folders, search their filenames and
extracted text, and export keyword results as a PDF.

Built for SWENG 411 by Keira Kennedy, Davis Sanyuk, and Kobi Nakwor.

## Features

- Private, per-account workspaces with nested folders
- Upload and preview PDFs, Word documents, PowerPoint presentations, text files,
  and supported recordings
- Search across all of the signed-in user's folders by filename and indexed text
- Search-result PDF export with duplicate sentences removed and query matches
  highlighted
- Transcription and searchable transcripts for supported recordings

Text search depends on the trusted indexing worker processing ready files.
The extractor reads selectable document text; OCR for scanned pages and text
inside images is not currently included.

## Stack

- Frontend: React, Vite, and Supabase JavaScript client
- Database, authentication, and private file storage: Supabase
- Backend services and indexing worker: Python, FastAPI, and Supabase
- Search: PostgreSQL full-text/literal search and optional hybrid retrieval

## Getting Started

The database and file storage are hosted in Supabase; a local database is not
required. The frontend is configured using
[`backend/NoteStream/frontend/supabase.config.json`](backend/NoteStream/frontend/supabase.config.json).
Use the same Supabase project for the frontend, migrations, Edge Functions, and
indexing worker.

### Recommended local startup

Use [start-local.sh](backend/NoteStream/scripts/start-local.sh) to start the
frontend and FastAPI with keyword search. On Windows, use Ubuntu in WSL2.
Install Node.js 24 with npm, Python 3.13, `uv`, Bash 4.3+, and `curl`.
See the [setup guide](backend/NoteStream/SETUP.md) for installation commands.

From the repository root, run

```bash
cd backend/NoteStream
bash scripts/start-local.sh
```

Open <http://127.0.0.1:5173>. Keep the terminal open while using the app.
Press Ctrl+C to stop both processes. The default mode searches existing
indexed text and leaves the indexing worker off.

### Optional hybrid search and automatic indexing

To index new uploads locally, install `util-linux` and LibreOffice Writer and
Impress for Office file extraction. Apply the Supabase migrations and deploy
the `hybrid-search` and `search-embed` Edge Functions. Sign in to the Supabase
CLI or set `SUPABASE_SERVICE_ROLE_KEY` in your shell.

Stop any running launcher, then run this from `backend/NoteStream`

```bash
bash scripts/start-local.sh --hybrid
```

The launcher downloads the pinned search tokenizer and starts the indexing
worker alongside the frontend and FastAPI.

### Optional backfill for existing files

To queue existing ready files for indexing, keep the hybrid launcher running
and use a second WSL terminal. From the same `backend/NoteStream` directory:

```bash
cd Note_Stream_Backend
export SUPABASE_URL="$(node -p "require('../frontend/supabase.config.json').url")"
read -rsp "Supabase service-role key: " SUPABASE_SERVICE_ROLE_KEY
echo
export SUPABASE_SERVICE_ROLE_KEY
uv run python search_worker.py --backfill --batch-size 50
```

Use the service-role key from the same Supabase project as the URL. The prompt
hides the key as you type. Never put this key in frontend configuration, commit
it, or share it. Backfill queues work; the running worker processes it.

See [`backend/NoteStream/SETUP.md`](backend/NoteStream/SETUP.md) for complete
installation steps, prerequisites, troubleshooting, and pagination for larger
backfills. See [`backend/NoteStream/supabase/HYBRID_SEARCH.md`](backend/NoteStream/supabase/HYBRID_SEARCH.md)
for worker deployment and search operations.

## Project Structure

- `backend/NoteStream/frontend/` — React application
- `backend/NoteStream/Note_Stream_Backend/` — FastAPI services and search worker
- `backend/NoteStream/supabase/` — Supabase migrations, functions, tests, and docs
- `backend/NoteStream/scripts/` — Local launch and deployment utilities
- `docs/` — Project requirements and design documentation
