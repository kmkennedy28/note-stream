#!/usr/bin/env node
// Run from backend/NoteStream using Node's --env-file. No extra packages needed.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PROJECT = 'hioxdshycdueykoplqgy';
const VERSION = '20261027000000';
const ROOT = path.resolve(__dirname, '..');
const TABLES = ['profiles', 'workspaces', 'folders', 'materials', 'transcripts', 'document_chunks',
  'chunk_embeddings', 'topics', 'topic_chunks', 'summaries', 'summary_citations', 'search_history', 'storage_cleanup_jobs'];
const read = file => fs.readFileSync(path.join(ROOT, 'supabase', file), 'utf8').replace(/\r\n/g, '\n');
const sqlString = value => "'" + value.replace(/'/g, "''") + "'";

function transactionBody(source, ending) {
  const start = /^((?:\s|--[^\n]*(?:\n|$))*)begin(?: read only)?;/i;
  const end = new RegExp(`\\b${ending};\\s*$`, 'i');
  if (!start.test(source) || !end.test(source)) throw new Error('Unexpected SQL transaction boundaries; deployment stopped.');
  return source.replace(start, '$1').replace(end, '');
}

function bundles() {
  const migration = read(`migrations/${VERSION}_note_stream.sql`);
  const body = transactionBody(migration, 'commit');
  const verification = transactionBody(read('verify.sql'), 'rollback');
  const tests = transactionBody(read('tests/database.sql'), 'rollback');
  return {
    migration,
    checksum: crypto.createHash('md5').update(migration).digest('hex'),
    validate: `begin;\n${body}\n${verification}\n${tests}\nrollback;`,
    apply: `begin;
      select pg_advisory_xact_lock(hashtext('note_stream_schema_migration'), 0);
      ${body}
      create schema if not exists supabase_migrations;
      create table if not exists supabase_migrations.schema_migrations (
        version text primary key, statements text[], name text
      );
      insert into supabase_migrations.schema_migrations(version, statements, name)
      values (${sqlString(VERSION)}, array[${sqlString(migration)}]::text[], 'note_stream');
      commit;`,
  };
}

async function deploy({ token = process.env.SUPABASE_ACCESS_TOKEN, fetchImpl = fetch, log = console.log } = {}) {
  if (!token?.startsWith('sbp_')) throw new Error('SUPABASE_ACCESS_TOKEN must be a personal access token beginning with sbp_.');
  const files = bundles();
  async function request(route, body, method = 'POST') {
    let response;
    try {
      response = await fetchImpl(`https://api.supabase.com/v1/projects/${PROJECT}${route}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(60000),
      });
    } catch (error) {
      throw new Error(`Supabase connection failed (${error.cause?.code || error.code || error.name}).`);
    }
    const text = await response.text();
    if (!response.ok) {
      const safe = text.replaceAll(token, '[redacted]').slice(0, 1600);
      throw new Error(`Supabase HTTP ${response.status}: ${safe}`);
    }
    return text ? JSON.parse(text) : null;
  }
  const query = (sql, readOnly = false) => request('/database/query', { query: sql, read_only: readOnly });
  let stage = 'preflight';
  try {
    log(`Inspecting Supabase project ${PROJECT}...`);
    const inventoryRows = await query(`select json_build_object(
      'postgres_version', current_setting('server_version_num')::int,
      'objects', (select coalesce(json_agg(c.relname), '[]'::json) from pg_class c
        join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public'
        and c.relname in (${[...TABLES, 'visible_materials'].map(sqlString).join(',')})),
      'private_schema', exists(select 1 from pg_namespace where nspname = 'ns_private'),
      'functions', (select coalesce(json_agg(p.proname), '[]'::json) from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
        and p.proname in ('initialize_account','search_materials_keyword','search_materials_semantic')),
      'vector_schema', (select n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'vector'),
      'bucket_exists', exists(select 1 from storage.buckets where id = 'note-stream-materials'),
      'storage_policies', (select coalesce(json_agg(policyname), '[]'::json) from pg_policies where schemaname = 'storage' and tablename = 'objects'),
      'has_history', to_regclass('supabase_migrations.schema_migrations') is not null
    ) as inventory;`, true);
    const raw = inventoryRows?.[0]?.inventory;
    const info = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!info || !Array.isArray(info.objects)) throw new Error('Unexpected database inventory response.');
    if (info.postgres_version < 170000 || info.postgres_version >= 180000) throw new Error('Expected the configured PostgreSQL 17 server.');
    if (info.vector_schema && info.vector_schema !== 'extensions') throw new Error('Existing vector extension is outside extensions; reconcile its dependencies first.');
    const history = info.has_history
      ? await query('select version, md5(array_to_string(statements, \'\')) as checksum from supabase_migrations.schema_migrations order by version', true)
      : [];
    const applied = history.find(row => row.version === VERSION);
    if (applied && applied.checksum !== files.checksum) throw new Error('Recorded migration differs from the local SQL; do not overwrite it.');
    if (!applied) {
      if (history.length) throw new Error('Existing migration history requires baseline reconciliation before this initial migration.');
      if (info.objects.length || info.private_schema || info.functions.length || info.bucket_exists) {
        throw new Error(`Application objects already exist; nothing overwritten. Conflicting tables/views: ${info.objects.join(', ') || 'none'}; inspect supabase/preflight.sql.`);
      }
      if (info.storage_policies.length) throw new Error(`Existing Storage policies require review before creating a private bucket: ${info.storage_policies.join(', ')}`);
      stage = 'transactional native-pgvector validation';
      log('Testing the new schema and database assertions with native pgvector; all validation changes will roll back...');
      await query(files.validate);
      stage = 'migration application';
      log('Validation passed. Creating 13 tables, policies, functions and private Storage bucket...');
      await query(files.apply);
    } else {
      log('The matching migration is already applied; checking the deployed database.');
    }
    stage = 'deployed schema verification';
    await query(read('verify.sql'), true);
    await query(read('tests/database.sql'));
    const recorded = await query(`select version, md5(array_to_string(statements, '')) as checksum
      from supabase_migrations.schema_migrations where version = ${sqlString(VERSION)}`, true);
    if (recorded?.[0]?.checksum !== files.checksum) throw new Error('Migration history verification failed.');

    stage = 'Auth password settings';
    const auth = await request('/config/auth', undefined, 'GET');
    // Preserve existing stronger requirements rather than replacing them.
    const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const digits = '0123456789';
    const groups = (auth.password_required_characters || '').split(':').filter(Boolean);
    const requires = alphabet => groups.some(group => [...group].every(char => alphabet.includes(char)));
    if (!requires(letters)) groups.push(letters);
    if (!requires(digits)) groups.push(digits);
    const requiredCharacters = groups.join(':');
    const minimumLength = Math.max(9, Number(auth.password_min_length) || 0);
    if (minimumLength !== auth.password_min_length || requiredCharacters !== auth.password_required_characters) {
      await request('/config/auth', { password_min_length: minimumLength, password_required_characters: requiredCharacters }, 'PATCH');
    }
    const checkAuth = await request('/config/auth', undefined, 'GET');
    if (Number(checkAuth.password_min_length) < minimumLength || checkAuth.password_required_characters !== requiredCharacters) {
      throw new Error('Hosted Auth password settings did not match the requested policy.');
    }
    log(`Done: 13 tables deployed and verified on ${PROJECT}. Native pgvector checks passed, test fixtures rolled back, and Auth password policy configured.`);
  } catch (error) {
    throw new Error(`Stopped during ${stage}: ${error.message}\nA retry checks migration history first. Do not reset the hosted database.`);
  }
}

module.exports = { bundles, deploy };
if (require.main === module) {
  deploy().catch(error => { console.error(error.message); process.exitCode = 1; });
}
