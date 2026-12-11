# Run NoteStream locally

1. Install Node.js 24, Python 3.13, `uv`, `curl`, and Bash 4.3+ (use WSL on Windows).
2. From `backend/NoteStream`, run `bash scripts/start-local.sh`. It installs dependencies and connects to the team's Supabase project.
3. Open <http://127.0.0.1:5173> and sign up or sign in. Press Ctrl+C to stop.

For hybrid search and indexing, sign in to the Supabase CLI with access to the team's project and add `--hybrid` when starting.
