# AssemblyAI media transcription

NoteStream keeps original media in the private `note-stream-materials` bucket.
The upload flow reserves and finalizes the material in PostgreSQL, then invokes
`transcribe-media` with its Supabase session. The function checks the user
and owner, claims one attempt, and sends a one-hour signed URL to AssemblyAI.
No media bytes pass through an Edge Function.

AssemblyAI runs Universal-2 asynchronously and sends a callback even if the
browser is closed after submission. `transcription-callback` checks the
dedicated webhook secret and the current attempt, retrieves the provider result,
and commits the transcript and searchable chunks together. If a callback is missed,
the material card can check the registered provider job without starting another
transcription. A submission without a confirmed provider ID can be retried once
its lease expires.

## Hosted project

The project is `hioxdshycdueykoplqgy`. Inspect its migration history before
applying pending migrations. Keep the earlier migration files for history.
Deploy `transcription-callback` before `transcribe-media` and use the CLI
with `--use-api` so both functions bundle the shared AssemblyAI module.

Set `ASSEMBLYAI_API_KEY` and a randomly generated
`ASSEMBLYAI_WEBHOOK_SECRET` in hosted Edge Function Secrets. The project
supplies the Supabase URL and service-role key to the Edge runtime. Both
functions disable the gateway's legacy JWT verifier. `transcribe-media`
still authenticates the user's bearer token using Supabase Auth, and the callback
uses its own token. Keep AssemblyAI on the free account without a payment method.
Free credits are finite, and exhausted credits surface as a transcription failure.

Run `supabase/verify_assemblyai_transcription.sql` after migration. Verify with a
short MP3 and MP4 while using an authenticated NoteStream test account. Close the
app after one submission and confirm completion on reopening. The previous Python
worker is unnecessary for transcription and remains available for legacy
translation and read-aloud.
