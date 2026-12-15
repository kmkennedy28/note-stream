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

For Windows, run the app from WSL2/Ubuntu. Install Node.js 24, Python 3.13,
`uv`, Bash 4.3+, `curl`, `util-linux`, and LibreOffice Writer and Impress.
Clone the repository somewhere accessible from WSL, then change to the
`backend/NoteStream` directory inside your clone:

```bash
cd /path/to/your/clone/backend/NoteStream
bash scripts/start-local.sh --hybrid
```

Open <http://127.0.0.1:5173>. Keep the terminal open while using the app; the
hybrid launcher starts the frontend, FastAPI, and search-indexing worker. It
downloads the pinned search tokenizer and installs project dependencies as
needed. The hybrid mode requires the Supabase migrations and `hybrid-search`
and `search-embed` Edge Functions to be deployed, plus either an authenticated
Supabase CLI or `SUPABASE_SERVICE_ROLE_KEY` in the WSL environment.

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
