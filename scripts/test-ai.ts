/**
 * Day 21: the full AI test. 20 varied sentences, each checked automatically.
 * Nothing is saved: the endpoint only returns drafts.
 *
 * Run with the server running in another window:  npm run test-ai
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
type Result = { status: string; draft: Draft; questions: string[]; assumptions: string[]; warnings: string[]; errorCode?: string };
type Check = [label: string, pass: (r: Result) => boolean];

const has = (list: string[], name: string) => list.some((a) => a.toLowerCase().includes(name.toLowerCase()));


const inDays = (n: number) => ymd(dayPlus(n));
const weekdayOf = (date: string | null) => (date ? new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`)) : '');
const daysAhead = (date: string | null) => (date ? Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${ymd(now)}T12:00:00Z`)) / 86400000) : NaN);
const rule = (r: Result) => r.draft.recurrenceRule ?? '';
const thisYear = ymd(now).slice(0, 4);
const nextYearIfPast = (mmdd: string) => (`${thisYear}-${mmdd}` >= ymd(now) ? `${thisYear}-${mmdd}` : `${Number(thisYear) + 1}-${mmdd}`);

const CASES: { text: string; checks: Check[] }[] = [
  { text: 'Meeting with Rahul tomorrow at 3 PM for one hour', checks: [
    ['tomorrow', (r) => r.draft.date === tomorrow],
    ['3:00–4:00 PM', (r) => r.draft.startTime === '15:00' && r.draft.endTime === '16:00'],
    ['with Rahul', (r) => has(r.draft.attendees, 'rahul')],
  ] },
  { text: 'Dentist on Friday at 10am', checks: [
    ['this Friday', (r) => !!r.draft.date && nextWeekday('Fri').includes(r.draft.date)],
    ['10:00 AM', (r) => r.draft.startTime === '10:00'],
    ['health', (r) => r.draft.category === 'health'],
  ] },
  { text: 'Gym every Monday at 7am', checks: [
    ['weekly on Monday', (r) => /WEEKLY/.test(rule(r)) && /MO/.test(rule(r))],
    ['7:00 AM', (r) => r.draft.startTime === '07:00'],
  ] },
  { text: 'Lunch with Priya on Saturday from 1 to 2:30pm', checks: [
    ['this Saturday', (r) => !!r.draft.date && nextWeekday('Sat').includes(r.draft.date)],
    ['1:00–2:30 PM', (r) => r.draft.startTime === '13:00' && r.draft.endTime === '14:30'],
  ] },
  { text: 'Call mum tomorrow', checks: [
    ['asks for a time', (r) => r.status === 'needs_more_info'],
    ['tomorrow', (r) => r.draft.date === tomorrow],
  ] },
  { text: 'Team standup every weekday at 9:30', checks: [
    ['repeats Mon–Fri only', (r) => /MO/.test(rule(r)) && /FR/.test(rule(r)) && !/SA|SU/.test(rule(r))],
    ['9:30 AM', (r) => r.draft.startTime === '09:30'],
  ] },
  { text: "Doctor's appointment in 3 days at 4:15pm", checks: [
    ['3 days from today', (r) => r.draft.date === inDays(3)],
    ['4:15 PM', (r) => r.draft.startTime === '16:15'],
    ['health', (r) => r.draft.category === 'health'],
  ] },
  { text: 'Pay rent on the 1st of every month', checks: [
    ['repeats monthly', (r) => /MONTHLY/.test(rule(r))],
    ['on the 1st', (r) => !!r.draft.date && r.draft.date.endsWith('-01')],
  ] },
  { text: "Mum's birthday on January 2nd", checks: [
    ['next 2 January', (r) => r.draft.date === nextYearIfPast('01-02')],
    ['all day', (r) => r.draft.allDay],
  ] },
  { text: 'Project deadline next Wednesday', checks: [
    ['a coming Wednesday', (r) => weekdayOf(r.draft.date) === 'Wed' && daysAhead(r.draft.date) >= 1 && daysAhead(r.draft.date) <= 14],
  ] },
  { text: 'Movie night with friends tonight at 8', checks: [
    ['today', (r) => r.draft.date === ymd(now)],
    ['8:00 PM', (r) => r.draft.startTime === '20:00'],
    ['social', (r) => r.draft.category === 'social'],
  ] },
  { text: 'Breakfast meeting tomorrow at 7:30 am for 45 minutes', checks: [
    ['tomorrow', (r) => r.draft.date === tomorrow],
    ['7:30–8:15 AM', (r) => r.draft.startTime === '07:30' && r.draft.endTime === '08:15'],
  ] },
  { text: 'Yoga class every Tuesday and Thursday at 6pm', checks: [
    ['weekly on Tue + Thu', (r) => /WEEKLY/.test(rule(r)) && /TU/.test(rule(r)) && /TH/.test(rule(r))],
    ['6:00 PM', (r) => r.draft.startTime === '18:00'],
  ] },
  { text: 'Flight to Chicago on December 28 at 6:45 AM', checks: [
    ['28 December', (r) => r.draft.date === nextYearIfPast('12-28')],
    ['6:45 AM', (r) => r.draft.startTime === '06:45'],
  ] },
  { text: 'Conference all day on December 30', checks: [
    ['30 December', (r) => r.draft.date === nextYearIfPast('12-30')],
    ['all day', (r) => r.draft.allDay],
  ] },
  { text: 'Coffee with Sam at noon tomorrow', checks: [
    ['tomorrow at 12:00 PM', (r) => r.draft.date === tomorrow && r.draft.startTime === '12:00'],
    ['with Sam', (r) => has(r.draft.attendees, 'sam')],
  ] },
  { text: 'Parent-teacher meeting on Thursday from 4 to 4:30 pm', checks: [
    ['this Thursday', (r) => !!r.draft.date && nextWeekday('Thu').includes(r.draft.date)],
    ['4:00–4:30 PM', (r) => r.draft.startTime === '16:00' && r.draft.endTime === '16:30'],
  ] },
  { text: 'Remind me to submit the report on Friday at 5pm', checks: [
    ['this Friday', (r) => !!r.draft.date && nextWeekday('Fri').includes(r.draft.date)],
    ['5:00 PM', (r) => r.draft.startTime === '17:00'],
  ] },
  { text: "What's the weather like today?", checks: [
    ['politely says it is not an event', (r) => r.errorCode === 'NOT_A_SCHEDULING_REQUEST'],
  ] },
  { text: 'Schedule something', checks: [
    ['asks for details instead of guessing', (r) => r.errorCode === 'NOT_A_SCHEDULING_REQUEST' || r.status === 'needs_more_info'],
  ] },
];

function fmt12(t: string | null) {
  if (!t) return '?';
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function show(r: Result) {
  if (r.errorCode) {
    console.log(`     ${dim('Reply:     ' + (r.questions[0] ?? ''))}`);
    return;
  }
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
  if (res.status === 422 && json?.error?.code === 'NOT_A_SCHEDULING_REQUEST') {
    const empty: Draft = { title: '', date: null, startTime: null, endTime: null, category: 'personal', attendees: [], recurrenceRule: null, allDay: false };
    return { ok: true, r: { status: 'not_an_event', draft: empty, questions: [json.error.message], assumptions: [], warnings: [], errorCode: 'NOT_A_SCHEDULING_REQUEST' } };
  }
  if (!res.ok) return { ok: false, msg: `${res.status} ${json?.error?.code ?? ''} ${json?.error?.message ?? ''}` };
  return { ok: true, r: json.data };
}

async function main() {
  console.log(bold('\nChronoAI – full AI test (20 sentences)\n'));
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
    if (i > 0) await new Promise((r) => setTimeout(r, 3200));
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
  const goal = 18;
  const line = `  ${sentencesOk} of ${CASES.length} sentences fully correct (goal: ${goal}).`;
  if (sentencesOk >= goal) console.log(green(bold(line + ' ✓ Day 21 passed.')));
  else console.log(yellow(bold(line)) + ' Send Claude a screenshot of the ✗ lines.');
  console.log(dim('  Nothing was saved – these are drafts only.\n'));

  await supabase.auth.signOut().catch(() => {});
}

main().catch((e) => {
  console.log(red(`\n  Unexpected error: ${e?.message ?? e}\n`));
  process.exit(1);
});
