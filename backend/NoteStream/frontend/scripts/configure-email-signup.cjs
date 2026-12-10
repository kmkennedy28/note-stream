// Run with: node --env-file=../Note_Stream_Backend/.env scripts/configure-email-signup.cjs
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const env = fs.readFileSync(path.join(__dirname, '../.env.local'), 'utf8');
  const url = env.match(/^VITE_SUPABASE_URL\s*=\s*["']?([^\s"']+)/m)?.[1];
  const project = new URL(url).hostname.split('.')[0];
  const key = env.match(/^VITE_SUPABASE_PUBLISHABLE_KEY\s*=\s*["']?([^\s"']+)/m)?.[1];
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!key || !/^[a-z]{20}$/.test(project)) throw new Error('Missing publishable key or hosted project URL in .env.local.');
  async function checkPublicSettings() {
    const response = await fetch(`${url.replace(/\/$/, '')}/auth/v1/settings`, {
      headers: { apikey: key }, signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`Public Auth settings request failed: HTTP ${response.status}`);
    const settings = await response.json();
    if (settings.disable_signup) throw new Error('Account creation is disabled in Supabase Auth.');
    if (settings.external?.email !== true) throw new Error('Email/password authentication is disabled in Supabase Auth.');
    return settings.mailer_autoconfirm === true;
  }
  if (await checkPublicSettings()) {
    console.log('Verified through public Auth settings: email signup is enabled and confirmation emails are disabled.');
    return;
  }
  console.log('Confirmed: signup still requires confirmation emails and is subject to email-send limits.');
  if (process.argv.includes('--check')) throw new Error('Disable Confirm email under Authentication > Sign In / Providers > Email.');
  if (!token) throw new Error('Missing SUPABASE_ACCESS_TOKEN. Set a valid management token or disable Confirm email in the dashboard.');
  const endpoint = `https://api.supabase.com/v1/projects/${project}/config/auth`;
  async function request(method, body) {
    const response = await fetch(endpoint, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30000),
    });
    if (response.status === 401) throw new Error('Supabase rejected SUPABASE_ACCESS_TOKEN (HTTP 401). Replace it with a valid management token in ../Note_Stream_Backend/.env, or disable Confirm email in the dashboard. No configuration was changed.');
    if (!response.ok) throw new Error(`Auth configuration request failed: HTTP ${response.status}`);
    return response.json();
  }
  const before = await request('GET');
  console.log(`Project ${project}: email confirmation ${before.mailer_autoconfirm ? 'disabled' : 'enabled'}.`);
  if (!before.mailer_autoconfirm) await request('PATCH', { mailer_autoconfirm: true });
  const after = await request('GET');
  if (after.mailer_autoconfirm !== true) throw new Error('Email confirmation setting did not persist.');
  if (!await checkPublicSettings()) throw new Error('Public Auth settings still require confirmation emails. Check the project configuration before retrying signup.');
  console.log('Verified: new email/password accounts can sign in without confirmation emails.');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
