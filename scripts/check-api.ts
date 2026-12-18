/**
 * Day 11 check: logs in as you through Supabase and tries every event endpoint
 * on the server running at http://localhost:<PORT>. Creates one test event and
 * deletes it again at the end.
 *
 * Run with the server already running in another window:  npm run check
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import readline from 'node:readline';

const PORT = process.env.PORT || '4000';
const BASE = `http://localhost:${PORT}/api/v1`;
const SUPABASE_URL = process.env.SUPABASE_URL ?? '';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY ?? '';

const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

let passed = 0;
let failed = 0;
function pass(name: string, detail = '') {
  passed++;
  console.log(`  ${green('PASS')}  ${name}${detail ? `  ${detail}` : ''}`);
}
function fail(name: string, detail: string) {
  failed++;
  console.log(`  ${red('FAIL')}  ${name}  ${detail}`);
}

/** Asks a question; hides what you type when `secret` is true. */
function ask(question: string, secret = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (secret) {
      const r = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
      r._writeToOutput = (s: string) => {
        if (s.includes(question)) r.output.write(s);
        else if (s === '\r\n' || s === '\n') r.output.write(s);
        else r.output.write('*');
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (secret) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json: any = null;
  if (res.status !== 204) {
    try {
      json = await res.json();
    } catch {
      json = null;
    }
  }
  return { status: res.status, json };
}

async function main() {
  console.log(bold('\nChronoAI API check\n'));

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.log(red('SUPABASE_URL and SUPABASE_ANON_KEY must be set in .env (see Day 9).'));
    process.exit(1);
  }

  // 1. Is the server running?
  try {
    const h = await call('GET', '/health');
    if (h.status === 200 && h.json?.data?.status === 'ok') pass('Server is running', `(${BASE})`);
    else return fail('Server is running', `got status ${h.status}`);
  } catch {
    console.log(red(`  Can't reach ${BASE}.`));
    console.log('  Start the server first in another cmd window:  npm run dev\n');
    process.exit(1);
  }

  // 2. Protected without a login?
  const anon = await call('GET', '/events');
  anon.status === 401 ? pass('Events are blocked without a login', '(401)') : fail('Events are blocked without a login', `expected 401, got ${anon.status}`);

  // 3. Log in exactly as the app does.
  console.log(yellow('\n  Log in with the account you created in the app on Day 10.'));
  console.log(yellow('  (Your password is only sent to Supabase and is never shown or saved.)\n'));
  const email = await ask('  Email: ');
  const password = await ask('  Password: ', true);
  console.log('');

  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: login, error: loginError } = await supabase.auth.signInWithPassword({ email, password });
  if (loginError || !login.session) {
    fail('Log in to Supabase', loginError?.message ?? 'no session returned');
    return;
  }
  pass('Log in to Supabase', `(${login.user?.email})`);
  const token = login.session.access_token;

  // 4. Who am I?
  const me = await call('GET', '/me', token);
  me.status === 200 && me.json?.data?.email === login.user?.email
    ? pass('Server recognises you', `(user ${String(me.json.data.id).slice(0, 8)}…)`)
    : fail('Server recognises you', `status ${me.status} ${JSON.stringify(me.json)}`);

  // 5–11. Create, read, update, validate, delete.
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(15, 0, 0, 0);
  const end = new Date(start.getTime() + 60 * 60000);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  let createdId: string | null = null;

  try {
    const created = await call('POST', '/events', token, {
      title: 'API check: test meeting',
      description: 'Created by npm run check. It deletes itself.',
      location: 'Online',
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      timezone: tz,
      category: 'work',
      reminderMinutes: [30],
    });
    if (created.status === 201 && created.json?.data?.id) {
      createdId = created.json.data.id;
      pass('Create an event', '(201)');
    } else {
      fail('Create an event', `status ${created.status} ${JSON.stringify(created.json?.error ?? created.json)}`);
      return;
    }

    const from = new Date(start.getTime() - 3600000).toISOString();
    const to = new Date(end.getTime() + 3600000).toISOString();
    const list = await call('GET', `/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, token);
    list.status === 200 && list.json?.data?.some((e: any) => e.id === createdId)
      ? pass('List events in a date range', `(${list.json.data.length} found)`)
      : fail('List events in a date range', `status ${list.status}`);

    const one = await call('GET', `/events/${createdId}`, token);
    one.status === 200 && one.json?.data?.title === 'API check: test meeting'
      ? pass('Read one event')
      : fail('Read one event', `status ${one.status}`);

    const upd = await call('PATCH', `/events/${createdId}`, token, { title: 'API check: renamed', category: 'social' });
    upd.status === 200 && upd.json?.data?.title === 'API check: renamed' && upd.json?.data?.category === 'social'
      ? pass('Edit an event')
      : fail('Edit an event', `status ${upd.status} ${JSON.stringify(upd.json?.error ?? '')}`);

    const bad = await call('POST', '/events', token, { title: 'Backwards', startsAt: end.toISOString(), endsAt: start.toISOString() });
    bad.status === 400 ? pass('Rejects an end time before the start', '(400)') : fail('Rejects an end time before the start', `expected 400, got ${bad.status}`);

    const del = await call('DELETE', `/events/${createdId}`, token);
    if (del.status === 204) {
      pass('Delete an event', '(204)');
      const gone = await call('GET', `/events/${createdId}`, token);
      gone.status === 404 ? pass('Deleted event is really gone', '(404)') : fail('Deleted event is really gone', `expected 404, got ${gone.status}`);
      createdId = null;
    } else {
      fail('Delete an event', `status ${del.status}`);
    }
  } finally {
    if (createdId) await call('DELETE', `/events/${createdId}`, token).catch(() => {});
  }

  // 12. AI endpoint (switched off until Day 15).
  const ai = await call('POST', '/ai/parse-event', token, { text: 'Lunch with Priya tomorrow at 1pm', timezone: tz });
  if (ai.status === 503 && ai.json?.error?.code === 'AI_NOT_CONFIGURED') pass('AI endpoint answers', '(switched off until Day 15, as expected)');
  else if (ai.status === 200) pass('AI endpoint answers', `(AI is on: ${ai.json?.data?.status ?? 'ok'})`);
  else fail('AI endpoint answers', `status ${ai.status} ${JSON.stringify(ai.json?.error ?? '')}`);

  await supabase.auth.signOut().catch(() => {});
}

main()
  .catch((err) => fail('Unexpected error', String(err?.message ?? err)))
  .finally(() => {
    const total = passed + failed;
    console.log('');
    if (failed === 0 && total > 0) console.log(green(bold(`  All ${total} checks passed.\n`)));
    else console.log(red(bold(`  ${failed} of ${total} checks failed.`)) + ' Send Claude a screenshot of this window.\n');
    process.exit(failed === 0 ? 0 : 1);
  });
