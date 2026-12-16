# Note Stream frontend

Run `npm.cmd install` and `npm.cmd run dev` from this directory.
Copy `.env.example` to `.env.local` and set the project's Supabase URL and
publishable key. Never place a service-role key in a Vite environment variable.
Restart Vite after changing environment values.

The frontend uses Supabase Auth and the schema in
`../supabase/migrations/20261027000000_note_stream.sql` and later migrations. Apply those schemas using
the rollout instructions in `../supabase/README.md` before using the app.

To let accounts sign in immediately without confirmation emails or email-send
limits during signup, turn off **Confirm email** in the Supabase dashboard under
**Authentication → Sign In / Providers → Email**. This is a hosted Auth setting;
changing frontend code cannot disable the provider's email limits.
Alternatively, with a valid `SUPABASE_ACCESS_TOKEN` in the backend environment,
run `node --env-file=../Note_Stream_Backend/.env scripts/configure-email-signup.cjs`
from this directory. It changes only email confirmation and verifies the setting.

Create an account with an email and password. Authentication runs only on form
submission, with duplicate submissions blocked while a request is pending.
Supabase enforces account requirements. After sign-in, the private workspace
and Unfiled folder are initialized automatically, using the user ID as the
default username. Existing accounts without a workspace are initialized too.

The sidebar reads real folders. Add Folder saves inside the selected folder, or
at the workspace root when the workspace is selected. Save name persists the
workspace name. Uploads can be saved to any existing folder, including the same
folders shown in the sidebar. Files are stored in the private
`note-stream-materials` Storage bucket, with their folder and metadata recorded
in `materials`. Files up to 50 MiB are accepted. After the upload is verified,
supported files become ready; recordings also queue transcription. The
search-ingestion worker extracts and indexes ready files. That worker must be
running for content search results. Failed uploads are marked failed.
Importance buttons persist to `materials`. Refresh reloads database records.
Folders and materials are fetched in pages, so Supabase's per-request row limit
does not truncate either list.
Search submits from the Search page, logs a pending search-history request, and
searches all of the signed-in user's folders regardless of the selected folder.
Search checks indexed file contents using full-text and literal matching, as
well as file names. Content results appear after the search worker extracts and
indexes the file; that worker must be running for new ready files and can
backfill older ones. Image-only/scanned text is not currently OCR'd.
The Summarize keyword button downloads a PDF containing the returned source sentences,
deduplicated and with matching keyword/phrase occurrences highlighted in blue.
Folder material lists show direct children. Signing out clears the workspace UI.
All database requests use the signed-in user's session and existing RLS policies.

The schema allows one workspace per account, so the former sample workspace
buttons have been replaced with the actual workspace and its folders.

Search extraction/indexing is implemented by the trusted worker documented in
`../supabase/HYBRID_SEARCH.md`; applying migrations queues work but does not
start the worker. Generated AI summaries and search-history completion still
require a trusted backend and are not implemented. The client does not bypass
those restrictions or mark pending requests as completed. No sample accounts
or materials are inserted automatically.

Validation: `npm.cmd run lint` and `npm.cmd run build`.
For an authenticated smoke test, create a folder, rename the workspace, refresh
and sign in again to confirm persistence. With processed materials present, test
folder selection, importance toggling and keyword search. A second account must
have its own empty workspace and must not see the first account's records.
