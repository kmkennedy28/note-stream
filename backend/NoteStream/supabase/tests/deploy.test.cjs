const { test } = require('node:test');
const assert = require('node:assert/strict');
const { deploy, bundles } = require('../../scripts/deploy-database.cjs');

function server(overrides = {}) {
  const calls = [];
  let auth = { password_min_length: 12, password_required_characters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789:!@#' };
  const fetchImpl = async (url, options) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ url, method: options.method, body });
    let result;
    if (url.endsWith('/database/query')) {
      const sql = body.query;
      if (sql.includes('as inventory;')) result = [{ inventory: {
        postgres_version: 170011, objects: [], private_schema: false, functions: [], vector_schema: null,
        bucket_exists: false, storage_policies: [], has_history: false, ...overrides.inventory,
      } }];
      else if (sql.includes('select version, md5')) result = [{ version: '20261027000000', checksum: bundles().checksum }];
      else if (sql.includes('fixture auth users') && sql.includes('create table public.profiles') && overrides.failValidation) {
        return { ok: false, status: 400, text: async () => JSON.stringify({ message: 'native vector validation failed' }) };
      } else result = [];
    } else if (options.method === 'PATCH') {
      auth = { ...auth, ...body };
      result = auth;
    } else result = auth;
    return { ok: true, status: 200, text: async () => JSON.stringify(result) };
  };
  return { calls, fetchImpl, auth: () => auth };
}

test('deployment applies only after rolled-back native validation and preserves stronger Auth requirements', async () => {
  const s = server();
  await deploy({ token: 'sbp_test', fetchImpl: s.fetchImpl, log() {} });
  const statements = s.calls.filter(c => c.body?.query).map(c => c.body.query);
  const validation = statements.findIndex(sql => sql.includes('fixture auth users') && sql.includes('create table public.profiles'));
  const application = statements.findIndex(sql => sql.includes('insert into supabase_migrations.schema_migrations'));
  assert(validation >= 0 && application > validation);
  assert.match(statements[validation], /rollback;\s*$/);
  assert.match(statements[application], /commit;\s*$/);
  assert.equal(s.auth().password_min_length, 12);
  assert.equal(s.auth().password_required_characters, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789:!@#');
});

test('a failed validation cannot reach migration application', async () => {
  const s = server({ failValidation: true });
  await assert.rejects(deploy({ token: 'sbp_test', fetchImpl: s.fetchImpl, log() {} }), /native vector validation failed/);
  assert(!s.calls.some(c => c.body?.query?.includes('insert into supabase_migrations.schema_migrations')));
});

test('existing tables stop deployment without modifying remote objects', async () => {
  const s = server({ inventory: { objects: ['profiles'] } });
  await assert.rejects(deploy({ token: 'sbp_test', fetchImpl: s.fetchImpl, log() {} }), /Application objects already exist/);
  assert.equal(s.calls.length, 1);
});

test('unreviewed storage policies stop deployment', async () => {
  const s = server({ inventory: { storage_policies: ['broad_access'] } });
  await assert.rejects(deploy({ token: 'sbp_test', fetchImpl: s.fetchImpl, log() {} }), /Storage policies require review/);
  assert.equal(s.calls.length, 1);
});

test('matching recorded migrations are verified rather than reapplied', async () => {
  const s = server({ inventory: { has_history: true, objects: ['profiles'] } });
  await deploy({ token: 'sbp_test', fetchImpl: s.fetchImpl, log() {} });
  assert(!s.calls.some(c => c.body?.query?.includes('create table public.profiles')));
});

test('network errors report the stage and never expose the token', async () => {
  const token = 'sbp_test_private_value';
  try {
    await deploy({ token, fetchImpl: async () => { throw Object.assign(new Error(token), { cause: { code: 'EACCES' } }); }, log() {} });
    assert.fail('Expected connection failure');
  } catch (error) {
    assert.match(error.message, /preflight.*EACCES/);
    assert(!error.message.includes(token));
  }
});
