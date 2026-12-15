#!/usr/bin/env node
// In-memory PostgreSQL tests. This never connects to a hosted project.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const root = path.resolve(__dirname, '..');
const dependencyRequire = process.env.NOTE_STREAM_TEST_MODULES
  ? createRequire(path.resolve(process.env.NOTE_STREAM_TEST_MODULES, 'package.json'))
  : createRequire(path.join(root, 'supabase/tests/package.json'));
const useShim = process.argv.includes('--vector-shim');

async function main() {
  const { PGlite } = dependencyRequire('@electric-sql/pglite');
  const extensions = useShim ? {} : { vector: dependencyRequire('@electric-sql/pglite-pgvector').vector };
  let assertions = 0;
  const db = new PGlite({ extensions });
  const onNotice = notice => {
    if (notice.message?.startsWith('PASS:')) {
      assertions++;
      console.log(notice.message);
    }
  };
  try {
    await db.exec(fs.readFileSync(path.join(root, 'supabase/tests/support/supabase-stubs.sql'), 'utf8'));
    await db.exec(fs.readFileSync(path.join(root, 'supabase/preflight.sql'), 'utf8'));
    let migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261027000000_note_stream.sql'), 'utf8');
    if (useShim) {
      console.warn('OFFLINE VECTOR SHIM: pgvector installation, native types and distance operators are NOT validated.');
      await db.exec(fs.readFileSync(path.join(root, 'supabase/tests/support/vector-shim.sql'), 'utf8'));
      migration = migration.replace('create extension if not exists vector with schema extensions;', '-- pgvector replaced only in this isolated offline test');
    }
    await db.exec(migration);
    await db.exec(fs.readFileSync(path.join(root, 'supabase/migrations/20261210000000_material_uploads.sql'), 'utf8'));
    await db.exec(fs.readFileSync(path.join(root, 'supabase/migrations/20261211000000_material_conversions.sql'), 'utf8'));
    await db.exec(fs.readFileSync(path.join(root, "supabase/migrations/20261212000000_groq_transcription.sql"), "utf8"));
    await db.exec(fs.readFileSync(path.join(root, "supabase/migrations/20261213000000_assemblyai_transcription.sql"), "utf8"));
    await db.exec(fs.readFileSync(path.join(root, "supabase/migrations/20261217000000_material_previews.sql"), "utf8"));
    await db.exec("alter table public.transcripts add column search_segments jsonb");
    await db.exec(fs.readFileSync(path.join(root, "supabase/migrations/20261218000000_retire_legacy_conversions.sql"), "utf8"));
    // The isolated harness skips the hosted hybrid search extensions.
    await db.exec("alter table public.materials add column content_version bigint default 1; alter table public.document_chunks add column source_version bigint default 1");
    await db.exec(fs.readFileSync(path.join(root, "supabase/migrations/20261219000000_search_material_names.sql"), "utf8"));
    await db.exec(fs.readFileSync(path.join(root, "supabase/migrations/20261220000000_search_literal_matches.sql"), "utf8"));
    await db.exec(fs.readFileSync(path.join(root, "supabase/migrations/20261221000000_local_transcription.sql"), "utf8"));
    await db.exec(fs.readFileSync(path.join(root, 'supabase/verify.sql'), 'utf8'));
    await db.exec(fs.readFileSync(path.join(root, 'supabase/tests/database.sql'), 'utf8'), { onNotice });
    if (assertions < 70) throw new Error(`Expected at least 70 assertions; only observed ${assertions}`);
    // A completed test transaction must leave no private fixture records.
    const result = await db.query('select count(*)::int as count from auth.users');
    if (result.rows[0].count !== 0) throw new Error('Test transaction leaked fixture accounts');
    console.log(`\n${assertions} database assertions passed; fixture rollback verified.`);
    if (useShim) console.warn('Run the same SQL on Supabase or rerun with real pgvector before deployment.');
  } finally {
    await db.close();
  }
}

main().catch(error => {
  console.error(error.message);
  if (error.where) console.error(error.where);
  if (error.position) console.error(`SQL position: ${error.position}`);
  process.exitCode = 1;
});
