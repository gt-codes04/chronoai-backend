import { describe, expect, it } from 'vitest';
import { normalizeDraft } from '../src/ai/normalizeDraft';
import type { RawEventDraft } from '../src/ai/types';
import { addDays, isRealDate, isValidTime, zonedTimeToUtc } from '../src/utils/timezone';

const NOW = new Date('2026-12-02T19:04:00.000Z'); // 3 Dec 2026, 00:34 in India

function draft(overrides: Partial<RawEventDraft> = {}): RawEventDraft {
  return {
    title: 'Meeting with Rahul',
    description: '',
    date: '2026-12-04',
    start_time: '15:00',
    end_time: null,
    duration_minutes: 60,
    all_day: false,
    location: null,
    attendees: ['Rahul'],
    category: 'work',
    recurrence_rule: null,
    assumptions: [],
    clarification_questions: [],
    ...overrides,
  };
}

describe('time-zone helpers', () => {
  it('converts local time to UTC', () => {
    expect(zonedTimeToUtc('2026-12-04', '15:00', 'Asia/Kolkata').toISOString()).toBe('2026-12-04T09:30:00.000Z');
    expect(zonedTimeToUtc('2026-12-04', '15:00', 'UTC').toISOString()).toBe('2026-12-04T15:00:00.000Z');
  });

  it('handles daylight saving time', () => {
    // New York: winter is UTC-5, summer is UTC-4
    expect(zonedTimeToUtc('2026-01-15', '09:00', 'America/New_York').toISOString()).toBe('2026-01-15T14:00:00.000Z');
    expect(zonedTimeToUtc('2026-07-15', '09:00', 'America/New_York').toISOString()).toBe('2026-07-15T13:00:00.000Z');
  });

  it('validates dates and times', () => {
    expect(isRealDate('2028-02-29')).toBe(true);
    expect(isRealDate('2026-02-29')).toBe(false);
    expect(isRealDate('04-12-2026')).toBe(false);
    expect(isValidTime('23:59')).toBe(true);
    expect(isValidTime('24:00')).toBe(false);
    expect(isValidTime('3 PM')).toBe(false);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('normalizeDraft', () => {
  it('builds exact start and end instants from a duration', () => {
    const r = normalizeDraft(draft(), 'Asia/Kolkata', NOW);
    expect(r.missingFields).toEqual([]);
    expect(r.draft.startsAt).toBe('2026-12-04T09:30:00.000Z');
    expect(r.draft.endsAt).toBe('2026-12-04T10:30:00.000Z');
    expect(r.draft.endTime).toBe('16:00');
  });

  it('prefers an explicit end time', () => {
    const r = normalizeDraft(draft({ end_time: '17:30', duration_minutes: null }), 'Asia/Kolkata', NOW);
    expect(r.draft.endTime).toBe('17:30');
    expect(r.draft.endsAt).toBe('2026-12-04T12:00:00.000Z');
  });

  it('rolls an event past midnight into the next day', () => {
    const r = normalizeDraft(draft({ start_time: '22:00', end_time: '01:00', duration_minutes: null }), 'UTC', NOW);
    expect(r.draft.endsAt).toBe('2026-12-05T01:00:00.000Z');
    expect(r.warnings.join(' ')).toMatch(/next day/);
  });

  it('crosses midnight with a duration too', () => {
    const r = normalizeDraft(draft({ start_time: '23:30', duration_minutes: 90 }), 'UTC', NOW);
    expect(r.draft.endsAt).toBe('2026-12-05T01:00:00.000Z');
  });

  it('defaults to one hour and records the assumption', () => {
    const r = normalizeDraft(draft({ duration_minutes: null }), 'UTC', NOW);
    expect(r.draft.endTime).toBe('16:00');
    expect(r.assumptions.length).toBe(1);
  });

  it('rejects silly durations', () => {
    const r = normalizeDraft(draft({ duration_minutes: 5000 }), 'UTC', NOW);
    expect(r.draft.endTime).toBe('16:00');
    expect(r.warnings.join(' ')).toMatch(/isn't allowed/);
  });

  it('makes all-day events span the whole local day', () => {
    const r = normalizeDraft(draft({ all_day: true, start_time: null, duration_minutes: null }), 'Asia/Kolkata', NOW);
    expect(r.missingFields).toEqual([]);
    expect(r.draft.startsAt).toBe('2026-12-03T18:30:00.000Z');
    expect(r.draft.endsAt).toBe('2026-12-04T18:30:00.000Z');
    expect(r.draft.startTime).toBeNull();
  });

  it('reports every missing field with a question', () => {
    const r = normalizeDraft(draft({ title: ' ', date: null, start_time: null }), 'UTC', NOW);
    expect(r.missingFields).toEqual(['title', 'date', 'startTime']);
    expect(r.questions).toHaveLength(3);
    expect(r.draft.startsAt).toBeNull();
  });

  it('keeps valid repeat rules and drops invalid ones', () => {
    expect(normalizeDraft(draft({ recurrence_rule: 'freq=weekly;byday=mo' }), 'UTC', NOW).draft.recurrenceRule).toBe(
      'FREQ=WEEKLY;BYDAY=MO',
    );
    const bad = normalizeDraft(draft({ recurrence_rule: 'every monday' }), 'UTC', NOW);
    expect(bad.draft.recurrenceRule).toBeNull();
    expect(bad.warnings.join(' ')).toMatch(/repeat pattern/);
  });

  it('cleans attendees and merges Claude\'s questions', () => {
    const r = normalizeDraft(
      draft({ attendees: [' Rahul ', 'rahul', 'Priya', ''], clarification_questions: ['Which Rahul?'] }),
      'UTC',
      NOW,
    );
    expect(r.draft.attendees).toEqual(['Rahul', 'Priya']);
    expect(r.questions).toEqual(['Which Rahul?']);
  });
});
