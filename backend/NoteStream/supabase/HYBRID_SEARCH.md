# Hybrid search staging runbook

The pipeline uses the same Supabase project for auth, database, queues, Edge inference, and private source storage. Set the frontend flag only after validating the staging deployment. Commands run from the directory containing `supabase/config.toml` unless shown otherwise.

## Database and functions

```bash
supabase link --project-ref "$STAGING_PROJECT_REF"
supabase db push --dry-run
supabase db push
supabase functions deploy hybrid-search --project-ref "$STAGING_PROJECT_REF"
supabase functions deploy search-embed --project-ref "$STAGING_PROJECT_REF"
supabase functions deploy transcribe-media --project-ref "$STAGING_PROJECT_REF"
supabase functions deploy transcription-callback --project-ref "$STAGING_PROJECT_REF"
psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/hybrid_search.sql
```

The transcription functions keep their existing credentials. The search functions use the Supabase runtime credentials. Apply migrations before updating transcription callbacks. Use a privileged **staging** connection for the rollback-only SQL test.

## Python worker and backfill

On the non-root Linux worker, install LibreOffice Writer and Impress and util-linux, and enable the existing Office conversion isolation. Supply the project URL and service-role key through the worker secret store. In the worker package:

```bash
cd Note_Stream_Backend
curl -fL https://huggingface.co/Supabase/gte-small/resolve/25cdb43c0ac878504200599202926f007c23afbf/tokenizer.json -o /tmp/gte-small-tokenizer.json
export GTE_SMALL_TOKENIZER_FILE=/tmp/gte-small-tokenizer.json
uv run --with tokenizers==0.22.2 python search_worker.py
```

Keep the worker running. The command below previews the first batch and prints the cursor. Remove `--dry-run` to enqueue, then supply the last returned cursor to continue. Restart from the beginning with `--failed-only` after correcting a worker failure.

```bash
uv run python search_worker.py --backfill --dry-run --batch-size 50
uv run python search_worker.py --backfill --batch-size 50
uv run python search_worker.py --backfill --batch-size 50 --after "$CURSOR"
uv run python search_worker.py --backfill --failed-only --batch-size 50
```

Jobs have a five-minute queue visibility timeout. The worker bounds its processing to four minutes and retries with jitter. A killed worker leaves the job visible again after the timeout. The completion transaction checks the current source version and delivery count before writing and removing the message. The worker dispatches one inference per Edge invocation. Old transcripts without provider timings remain searchable with blank timing fields.

## Evaluation and rollback

Upload the texts from `evaluation/materials.json` as TXT materials in an isolated staging folder. Rename them to the JSON keys, wait for indexing, then set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SEARCH_EVAL_USER_TOKEN`, and `SEARCH_EVAL_FOLDER`. Run `node supabase/evaluation/measure.mjs` from the application root. This smoke corpus compares keyword-only and hybrid. From a trusted staging runner, supply the staging service-role key as `SUPABASE_SERVICE_ROLE_KEY` to also measure semantic-only. That key is used to generate the benchmark query embeddings. All result retrieval uses the evaluation user token. HTTP RPC timing includes transport, so use PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` or staging database instrumentation for database-only timings. The initial cosine floor of 0.80 is provisional. Use a larger, held-out corpus to calibrate the floor and characterize runtime performance before rollout.

Build the staging frontend with `VITE_HYBRID_SEARCH_ENABLED=true npm --prefix frontend run build` and deploy it through the frontend host. To roll back, rebuild with the flag set to `false` and redeploy. Leaving the worker running keeps the keyword index current. No production migration, backfill, or release is part of these staging commands.

## Local laptop launcher

From the application root, run `./scripts/start-local.sh` to start Vite, FastAPI,
and the search worker against `hioxdshycdueykoplqgy`. The launcher requires Bash
4.3+, Node/npm, and uv. Sign in to the Supabase CLI or export the project's service-role key in the shell, then
supply the publishable key in `frontend/.env.local` or in the shell.
Keep the service-role key out of frontend environment files. The launcher enables hybrid search by default. Use `--keyword-only` to start without the search worker. Set `NOTESTREAM_WEB_PORT` or `NOTESTREAM_API_PORT` to use different local ports. Press Ctrl+C to stop the local processes.
