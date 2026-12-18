#!/usr/bin/env node
/*
 * ChronoAI security check (Day 24).
 * Run from the backend folder:  npm run check-secrets
 *
 * Checks the backend folder and the app folder for:
 *   1. secret keys written anywhere that would be uploaded to GitHub
 *   2. .env files being ignored by Git (and .env.example kept)
 *   3. the app's .env holding only values that are safe inside a phone app
 *   4. the Anthropic key only ever living on the backend
 * It never prints a secret: matches are shown as the first few characters only.
 */
const fs = require('fs');
const path = require('path');

const backendDir = path.resolve(__dirname, '..');
const appCandidates = [
  path.resolve(backendDir, '..', 'chronoai-app', 'chronoai-app'),
  path.resolve(backendDir, '..', 'chronoai-app'),
];
const appDir = appCandidates.find((d) => fs.existsSync(path.join(d, 'app.json')));

const SKIP_DIRS = new Set(['node_modules', '.git', '.expo', 'dist', 'web-build', 'coverage', 'android', 'ios']);
const TEXT_EXT = /\.(ts|tsx|js|cjs|mjs|json|md|sql|txt|yml|yaml|env|example|html|css)$/i;

let failures = 0;
let warnings = 0;
const pass = (msg) => console.log(`  PASS  ${msg}`);
const fail = (msg) => {
  failures++;
  console.log(`  FAIL  ${msg}`);
};
const warn = (msg) => {
  warnings++;
  console.log(`  WARN  ${msg}`);
};
const mask = (s) => `${s.slice(0, 8)}…(${s.length} chars)`;

/** Reads the role inside a Supabase JWT key ("anon" or "service_role"). */
function jwtRole(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return payload.role;
  } catch {
    return undefined;
  }
}

/** Finds secret-looking values in some text. */
function findSecrets(text) {
  const found = [];
  for (const m of text.matchAll(/sk-ant-[A-Za-z0-9_-]{20,}/g)) found.push({ kind: 'Anthropic API key', value: m[0] });
  for (const m of text.matchAll(/sb_secret_[A-Za-z0-9_-]{10,}/g)) found.push({ kind: 'Supabase secret key', value: m[0] });
  for (const m of text.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g)) {
    if (jwtRole(m[0]) === 'service_role') found.push({ kind: 'Supabase service_role key', value: m[0] });
  }
  return found;
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), out);
    } else out.push(path.join(dir, entry.name));
  }
  return out;
}

/** True for .env, .env.local etc. — the files Git must never upload. */
const isPrivateEnv = (name) => name === '.env' || (name.startsWith('.env.') && name !== '.env.example');

function parseEnv(file) {
  const vars = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return vars;
}

function checkGitignore(dir, label) {
  const file = path.join(dir, '.gitignore');
  if (!fs.existsSync(file)) return fail(`${label}: no .gitignore file, so .env would be uploaded`);
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim());
  if (lines.includes('.env')) pass(`${label}: .env is ignored by Git`);
  else fail(`${label}: .gitignore does not list .env`);
  if (lines.includes('node_modules/') || lines.includes('node_modules')) pass(`${label}: node_modules is ignored by Git`);
  else warn(`${label}: .gitignore does not list node_modules/`);
  if (lines.includes('.env.*') && !lines.includes('!.env.example')) warn(`${label}: .env.example is ignored too; add the line !.env.example`);
}

function scanFolder(dir, label) {
  const files = walk(dir);
  let leaks = 0;
  for (const file of files) {
    const name = path.basename(file);
    if (isPrivateEnv(name)) continue; // private on purpose; checked separately
    if (!TEXT_EXT.test(name) && !name.startsWith('.')) continue;
    let text;
    try {
      if (fs.statSync(file).size > 2_000_000) continue;
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const s of findSecrets(text)) {
      leaks++;
      fail(`${label}: ${s.kind} written in ${path.relative(dir, file)} (${mask(s.value)}). Move it into .env.`);
    }
  }
  if (!leaks) pass(`${label}: no secret keys in the ${files.length} files that would be uploaded`);
}

console.log('\nChronoAI security check\n');

// ---- Backend --------------------------------------------------------------
console.log(`Backend folder: ${backendDir}`);
checkGitignore(backendDir, 'backend');
scanFolder(backendDir, 'backend');
const backendEnvFile = path.join(backendDir, '.env');
if (fs.existsSync(backendEnvFile)) {
  const env = parseEnv(backendEnvFile);
  const key = env.SUPABASE_ANON_KEY || '';
  if (key.startsWith('sb_secret_') || jwtRole(key) === 'service_role')
    fail('backend .env: SUPABASE_ANON_KEY is the SECRET key. Use the publishable / anon key instead (Row Level Security relies on it).');
  else if (key) pass('backend .env: Supabase key is the publishable / anon key');
  if (env.ANTHROPIC_API_KEY) pass('backend .env: Anthropic key is set here (the only place it belongs)');
} else warn('backend: no .env file found (the server needs one to run)');

// ---- App -----------------------------------------------------------------
console.log('');
if (!appDir) {
  warn(`app folder not found next to the backend (looked in ${appCandidates.join(' and ')}); app not checked`);
} else {
  console.log(`App folder: ${appDir}`);
  checkGitignore(appDir, 'app');
  scanFolder(appDir, 'app');

  const appEnvFile = path.join(appDir, '.env');
  if (fs.existsSync(appEnvFile)) {
    const env = parseEnv(appEnvFile);
    const allowed = ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_KEY', 'EXPO_PUBLIC_API_URL'];
    const extra = Object.keys(env).filter((k) => !allowed.includes(k));
    if (extra.length) warn(`app .env has extra settings (${extra.join(', ')}). Everything starting EXPO_PUBLIC_ is built into the phone app, so it must not be secret.`);
    const leaks = findSecrets(fs.readFileSync(appEnvFile, 'utf8'));
    if (leaks.length) leaks.forEach((s) => fail(`app .env: contains your ${s.kind} (${mask(s.value)}). Anything in the app can be read from the APK; secrets belong in the backend .env only.`));
    else pass('app .env: holds no secret keys (only values that are safe inside the app)');
  } else warn('app: no .env file found (the app needs one to run)');

  // The Anthropic key must never be used from the app.
  const mentions = walk(path.join(appDir, 'src'))
    .concat(walk(path.join(appDir, 'app')))
    .filter((f) => /ANTHROPIC|api\.anthropic\.com/.test(fs.readFileSync(f, 'utf8')));
  if (mentions.length) fail(`app code mentions Anthropic directly (${mentions.map((f) => path.relative(appDir, f)).join(', ')}). AI calls must go through the backend.`);
  else pass('app code never calls Anthropic directly (AI goes through your backend)');
}

console.log('');
if (failures) {
  console.log(`✗ ${failures} problem(s) found. Fix them before uploading to GitHub or Render.`);
  process.exit(1);
}
console.log(`✓ Day 24 passed. No secrets will be uploaded${warnings ? ` (${warnings} note(s) above to look at)` : ''}.`);
