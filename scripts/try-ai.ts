/**
 * Day 16: sends 5 sentences to the AI endpoint and checks what Claude understood.
 * Nothing is saved: the endpoint only returns drafts.
 *
 * Run with the server running in another window:  npm run try-ai
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import readline from 'node:readline';

const BASE = `http://localhost:${process.env.PORT || '4000'}/api/v1`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

function ask(question: string, secret = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (secret) {
      const r = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
      r._writeToOutput = (s: string) => {
        if (s.includes(question) || s === '\r\n' || s === '\n') r.output.write(s);
        else r.output.write('*');
      };
    }
    rl.question(question, (a) => {
      rl.close();
      if (secret) process.stdout.write('\n');
      resolve(a.trim());
    });
  });
}

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || process.env.DEFAULT_TIMEZONE || 'UTC';
const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const weekday = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(d);
const now = new Date();
const dayPlus = (n: number) => new Date(now.getTime() + n * 86400000);
const tomorrow = ymd(dayPlus(1));
/** Dates of the given weekday within the next 0–7 days (either counts as "on Friday"). */
const nextWeekday = (name: string) => [0, 1, 2, 3, 4, 5, 6, 7].map(dayPlus).filter((d) => weekday(d) === name).map(ymd);

type Draft = {
  title: string; date: string | null; startTime: string | null; endTime: string | null;
  category: string; attendees: string[]; recurrenceRule: string | null; allDay: boolean;
};
type Result = { status: string; draft: Draft; questions: string[]; assumptions: string[]; warnings: string[] };
type Check = [label: string, pass: (r: Result) => boolean];

const has = (list: string[], name: string) => list.some((a) => a.toLowerCase().includes(name.toLowerCase()));

const CASES: { text: string; checks: Check[] }[] = [
  {
    text: 'Schedule a meeting with Rahul tomorrow at 3 PM for one hour',
    checks: [
      ['date is tomorrow', (r) => r.draft.date === tomorrow],
      ['3:00–4:00 PM', (r) => r.draft.startTime === '15:00' && r.draft.endTime === '16:00'],
      ['Rahul is an attendee', (r) => has(r.draft.attendees, 'rahul')],
      ['ready to confirm', (r) => r.status === 'needs_confirmation'],
    ],
  },
  {
    text: 'Dentist appointment on Friday at 10am',
    checks: [
      ['date is this coming Friday', (r) => !!r.draft.date && nextWeekday('Fri').includes(r.draft.date)],
      ['starts 10:00 AM', (r) => r.draft.startTime === '10:00'],
      ['category is health', (r) => r.draft.category === 'health'],
    ],
  },
  {
    text: 'Gym every Monday at 7am',
    checks: [
      ['repeats weekly on Monday', (r) => /FREQ=WEEKLY/.test(r.draft.recurrenceRule ?? '') && /MO/.test(r.draft.recurrenceRule ?? '')],
      ['starts 7:00 AM', (r) => r.draft.startTime === '07:00'],
      ['category is health', (r) => r.draft.category === 'health'],
    ],
  },
  {
    text: 'Lunch with Priya on Saturday from 1 to 2:30pm',
    checks: [
      ['date is this coming Saturday', (r) => !!r.draft.date && nextWeekday('Sat').includes(r.draft.date)],
      ['1:00–2:30 PM', (r) => r.draft.startTime === '13:00' && r.draft.endTime === '14:30'],
      ['Priya is an attendee', (r) => has(r.draft.attendees, 'priya')],
    ],
  },
  {
    text: 'Call mum tomorrow',
    checks: [
      ['asks for the time instead of guessing', (r) => r.status === 'needs_more_info' && r.questions.length > 0],
      ['date is tomorrow', (r) => r.draft.date === tomorrow],
    ],
  },
];

function fmt12(t: string | null) {
  if (!t) return '?';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function show(r: Result) {
  const d = r.draft;
  const when = d.allDay ? 'all day' : `${fmt12(d.startTime)}${d.endTime ? ` – ${fmt12(d.endTime)}` : ''}`;
  console.log(`     Title:     ${bold(d.title || '(none)')}`);
  console.log(`     When:      ${d.date ?? '?'} · ${when}`);
  console.log(`     Category:  ${d.category}${d.attendees.length ? `   With: ${d.attendees.join(', ')}` : ''}`);
  if (d.recurrenceRule) console.log(`     Repeats:   ${d.recurrenceRule}`);
  console.log(`     Status:    ${r.status === 'needs_confirmation' ? green('ready – waits for you to confirm') : yellow('needs more info')}`);
  for (const q of r.questions) console.log(`     ${yellow('Question:')}  ${q}`);
  for (const a of r.assumptions) console.log(`     ${dim('Assumed:   ' + a)}`);
  for (const w of r.warnings) console.log(`     ${yellow('Warning:')}   ${w}`);
}

async function parse(token: string, text: string): Promise<{ ok: true; r: Result } | { ok: false; msg: string }> {
  const res = await fetch(`${BASE}/ai/parse-event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text, timezone: TZ }),
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, msg: `${res.status} ${json?.error?.code ?? ''} ${json?.error?.message ?? ''}` };
  return { ok: true, r: json.data };
}

async function main() {
  console.log(bold('\nChronoAI – does the AI understand sentences?\n'));
  console.log(dim(`  Today: ${ymd(now)} (${weekday(now)}) · time zone ${TZ}\n`));

  try {
    const h = await fetch(`${BASE}/health`);
    if (!h.ok) throw new Error();
  } catch {
    console.log(red(`  Can't reach ${BASE}. Start the server first:  npm run dev\n`));
    process.exit(1);
  }

  const email = await ask('  Email: ');
  const password = await ask('  Password: ', true);
  const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    console.log(red(`\n  Login failed: ${error?.message ?? 'no session'}\n`));
    process.exit(1);
  }
  const token = data.session.access_token;

  let sentencesOk = 0;
  for (const [i, c] of CASES.entries()) {
    console.log(`\n${bold(`${i + 1}. "${c.text}"`)}`);
    const out = await parse(token, c.text);
    if (!out.ok) {
      console.log(`     ${red('FAIL')}  ${out.msg}`);
      continue;
    }
    show(out.r);
    let all = true;
    for (const [label, test] of c.checks) {
      const ok = (() => {
        try {
          return test(out.r);
        } catch {
          return false;
        }
      })();
      all &&= ok;
      console.log(`     ${ok ? green('✓') : red('✗')} ${label}`);
    }
    if (all) sentencesOk++;
  }

  console.log('');
  if (sentencesOk === CASES.length) console.log(green(bold(`  All ${CASES.length} sentences understood correctly.`)));
  else console.log(yellow(bold(`  ${sentencesOk} of ${CASES.length} sentences fully correct.`)) + ' Send Claude a screenshot.');
  console.log(dim('  Nothing was saved – these are drafts only.\n'));

  // Bonus: try your own.
  for (;;) {
    const own = await ask('  Try your own sentence (or press Enter to finish): ');
    if (!own) break;
    const out = await parse(token, own);
    if (out.ok) show(out.r);
    else console.log(`     ${yellow(out.msg)}`);
    console.log('');
  }
  await supabase.auth.signOut().catch(() => {});
}

main().catch((e) => {
  console.log(red(`\n  Unexpected error: ${e?.message ?? e}\n`));
  process.exit(1);
});
