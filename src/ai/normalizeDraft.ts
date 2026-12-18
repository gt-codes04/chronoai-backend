// Validates and normalises what Claude extracted. Pure functions only (no
// network, no libraries), so every rule is easy to unit-test.
//
// Claude is good at understanding language but can still return an impossible
// date, a time like 25:00, or an end before the start. Nothing reaches the
// database without passing these checks AND the normal event validation.
import { RRULE_PATTERN } from '../utils/rrule';
import { addDays, isRealDate, isValidTime, zonedTimeToUtc } from '../utils/timezone';
import type { DraftField, EventDraft, NormalizedDraft, RawEventDraft } from './types';

const DEFAULT_DURATION_MINUTES = 60;
const MAX_DURATION_MINUTES = 24 * 60;

function clean(s: string | null | undefined, max: number): string {
  return (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function addMinutesToTime(date: string, time: string, minutes: number): { date: string; time: string } {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + minutes;
  const dayShift = Math.floor(total / 1440);
  const rest = ((total % 1440) + 1440) % 1440;
  return {
    date: addDays(date, dayShift),
    time: `${String(Math.floor(rest / 60)).padStart(2, '0')}:${String(rest % 60).padStart(2, '0')}`,
  };
}

export function normalizeDraft(raw: RawEventDraft, timezone: string, now: Date): NormalizedDraft {
  const missing: DraftField[] = [];
  const questions: string[] = [];
  const warnings: string[] = [];
  const assumptions = raw.assumptions.map((a) => clean(a, 200)).filter(Boolean);

  // Title
  const title = clean(raw.title, 200);
  if (!title) {
    missing.push('title');
    questions.push('What should I call this event?');
  }

  // Date
  let date: string | null = null;
  if (raw.date && isRealDate(raw.date)) date = raw.date;
  else {
    if (raw.date) warnings.push(`"${raw.date}" is not a valid date, so it was ignored.`);
    missing.push('date');
    questions.push('Which day is this on?');
  }

  // Times
  const allDay = raw.all_day === true;
  let startTime: string | null = null;
  let endTime: string | null = null;
  let endDate: string | null = date;

  if (!allDay) {
    if (raw.start_time && isValidTime(raw.start_time)) startTime = raw.start_time;
    else {
      if (raw.start_time) warnings.push(`"${raw.start_time}" is not a valid time, so it was ignored.`);
      missing.push('startTime');
      questions.push('What time does it start?');
    }

    if (startTime && date) {
      const duration = raw.duration_minutes;
      if (raw.end_time && isValidTime(raw.end_time)) {
        endTime = raw.end_time;
        if (endTime <= startTime) {
          // "10 pm to 1 am" ends the next day.
          endDate = addDays(date, 1);
          warnings.push('The end time is earlier than the start, so the event ends the next day.');
        }
      } else if (duration !== null && Number.isInteger(duration) && duration > 0 && duration <= MAX_DURATION_MINUTES) {
        const end = addMinutesToTime(date, startTime, duration);
        endTime = end.time;
        endDate = end.date;
      } else {
        if (raw.end_time) warnings.push(`"${raw.end_time}" is not a valid end time, so it was ignored.`);
        if (duration !== null) warnings.push(`A duration of ${duration} minutes isn't allowed (1 minute to 24 hours).`);
        const end = addMinutesToTime(date, startTime, DEFAULT_DURATION_MINUTES);
        endTime = end.time;
        endDate = end.date;
        assumptions.push('No end time or duration was given, so it is set to 1 hour.');
      }
    }
  }

  // Exact instants in UTC
  let startsAt: string | null = null;
  let endsAt: string | null = null;
  if (date && allDay) {
    startsAt = zonedTimeToUtc(date, '00:00', timezone).toISOString();
    endsAt = zonedTimeToUtc(addDays(date, 1), '00:00', timezone).toISOString();
  } else if (date && startTime && endTime && endDate) {
    startsAt = zonedTimeToUtc(date, startTime, timezone).toISOString();
    endsAt = zonedTimeToUtc(endDate, endTime, timezone).toISOString();
  }

  if (startsAt && new Date(startsAt) < now) {
    warnings.push('This time is in the past.');
    questions.push('This is in the past. Did you mean a future date?');
  }

  // Recurrence
  let recurrenceRule: string | null = null;
  if (raw.recurrence_rule) {
    const rule = raw.recurrence_rule.trim().toUpperCase();
    if (RRULE_PATTERN.test(rule)) recurrenceRule = rule;
    else warnings.push('The repeat pattern could not be understood, so the event does not repeat.');
  }

  // Attendees: trimmed, de-duplicated, capped
  const seen = new Set<string>();
  const attendees = raw.attendees
    .map((a) => clean(a, 200))
    .filter((a) => a && !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase()))
    .slice(0, 50);

  for (const q of raw.clarification_questions.map((x) => clean(x, 200)).filter(Boolean)) {
    if (!questions.includes(q)) questions.push(q);
  }

  const draft: EventDraft = {
    title,
    description: clean(raw.description, 2000),
    location: clean(raw.location, 300) || null,
    attendees,
    category: raw.category,
    allDay,
    timezone,
    date,
    startTime: allDay ? null : startTime,
    endTime: allDay ? null : endTime,
    startsAt,
    endsAt,
    recurrenceRule,
  };

  return { draft, missingFields: missing, questions, warnings, assumptions };
}
