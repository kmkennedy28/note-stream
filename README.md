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
- Backend services and indexing worker: Python, FastAPI, Supabase, and Whisper
- Search: PostgreSQL full-text/literal search and hybrid retrieval

## Getting Started

### Prerequisites
Use Linux or Ubuntu in WSL2 on Windows. The app connects to the team's hosted
Supabase project. Install Node.js 24, npm,
Python 3.13, uv, Bash 4.3+, and curl for local development.

### Configure Supabase

Copy `backend/NoteStream/.env.example` to `backend/NoteStream/.env` if missing.
Fill in the project URL and publishable key. Keep the file private.

### Run locally
From the repository root, run

```bash
cd backend/NoteStream
bash scripts/start-local.sh
```

Open <http://127.0.0.1:5173>. Keep the terminal open
and press Ctrl+C to stop the app.

## Project Structure

- `backend/NoteStream/frontend/` — React application
- `backend/NoteStream/Note_Stream_Backend/` — FastAPI services and search worker
- `backend/NoteStream/supabase/` — Supabase migrations, functions, tests, and docs
- `backend/NoteStream/scripts/` — Local launch and deployment utilities

## Team

| Name | Role |
| --- | --- |
| Keira | Project coordinator and frontend |
| Kobi | All-round assistance |
| Davis | Backend, database, and Python |

## Docs

- Project proposal
