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
in `materials`. Files up to 50 MiB are accepted. Uploaded records appear in the
workspace as processing; they become searchable/ready only after a trusted
processing backend handles them. Failed uploads are marked failed.
Importance buttons persist to `materials`. Refresh reloads database records.
Folders and materials are fetched in pages, so Supabase's per-request row limit
does not truncate either list.
Search submits from the Search page, logs a pending search-history request, and calls the
keyword search RPC with the current folder scope (including its descendants).
Folder material lists show direct children. Signing out clears the workspace UI.
All database requests use the signed-in user's session and existing RLS policies.

The schema allows one workspace per account, so the former sample workspace
buttons have been replaced with the actual workspace and its folders.

File extraction, AI summaries and search-history completion require a trusted
backend, which is not implemented in this repository. The client does not bypass
those restrictions or mark pending requests as completed. No sample accounts or
materials are inserted automatically.

Validation: `npm.cmd run lint` and `npm.cmd run build`.
For an authenticated smoke test, create a folder, rename the workspace, refresh
and sign in again to confirm persistence. With processed materials present, test
folder selection, importance toggling and keyword search. A second account must
have its own empty workspace and must not see the first account's records.
