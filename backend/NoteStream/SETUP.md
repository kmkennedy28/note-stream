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

For frontend/API only, run `bash scripts/start-local.sh` and open
<http://127.0.0.1:5173>. This does **not** run the search-indexing worker.
Press Ctrl+C in that terminal to stop the processes.

## Run hybrid search and automatic indexing

Hybrid search requires all database migrations applied to the configured
Supabase project and the `hybrid-search` and `search-embed` Edge Functions
deployed there. Confirm the URL in `frontend/supabase.config.json` is the same
project where migrations and functions are installed.

The launcher needs a server-side service-role key. Either set
`SUPABASE_SERVICE_ROLE_KEY` in the WSL environment, or install and log in to the
project's Supabase CLI:

```bash
npm install --prefix Note_Stream_Backend
Note_Stream_Backend/node_modules/.bin/supabase login
```

Then start the app and worker:

```bash
bash scripts/start-local.sh --hybrid
```

The launcher downloads frontend/Python dependencies as needed and downloads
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
export SUPABASE_URL="$(node -p "require('../frontend/supabase.config.json').url")"
read -rsp "Supabase service-role key: " SUPABASE_SERVICE_ROLE_KEY
echo
export SUPABASE_SERVICE_ROLE_KEY
uv run python search_worker.py --backfill --batch-size 50
```

Paste the key from the same Supabase project when prompted; input stays hidden.
The command reports a cursor. For accounts with more than 50 files, repeat
using `--after "$CURSOR"` with the cursor returned by the prior batch. Never
put the service-role key in frontend settings, source files, or chat.
