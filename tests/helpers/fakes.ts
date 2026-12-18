import { randomUUID } from 'node:crypto';
import type { EventExtractor, RawEventDraft } from '../../src/ai/types';
import { createApp } from '../../src/app';
import { AppError } from '../../src/errors/AppError';
import type { AuthVerifier } from '../../src/lib/supabase';
import type { EventRepository } from '../../src/repositories/eventRepository';
import type { CalendarEvent, EventListFilters, EventPatch, NewEvent } from '../../src/types/domain';

// In-memory stand-ins for Supabase and Claude, so tests are fast, free and offline.

export const USER_A = { id: '11111111-1111-4111-8111-111111111111', email: 'a@example.com' };
export const USER_B = { id: '22222222-2222-4222-8222-222222222222', email: 'b@example.com' };
export const TOKEN_A = 'token-user-a';
export const TOKEN_B = 'token-user-b';

export const fakeVerifier: AuthVerifier = async (token) => {
  if (token === TOKEN_A) return USER_A;
  if (token === TOKEN_B) return USER_B;
  throw AppError.unauthorized('Invalid or expired token');
};

export class InMemoryEventRepository implements EventRepository {
  events: CalendarEvent[] = [];

  async list(userId: string, f: EventListFilters) {
    const matching = this.events
      .filter((e) => e.userId === userId)
      .filter((e) => !f.category || e.category === f.category)
      .filter((e) => !f.to || e.startsAt <= f.to)
      .filter((e) => !f.from || e.endsAt >= f.from || e.recurrenceRule !== null)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return { items: matching.slice(f.offset, f.offset + f.limit), total: matching.length };
  }

  async findById(userId: string, id: string) {
    return this.events.find((e) => e.id === id && e.userId === userId) ?? null;
  }

  async create(userId: string, input: NewEvent) {
    const now = new Date().toISOString();
    const event: CalendarEvent = { ...input, id: randomUUID(), userId, createdAt: now, updatedAt: now };
    this.events.push(event);
    return event;
  }

  async update(userId: string, id: string, patch: EventPatch) {
    const event = await this.findById(userId, id);
    if (!event) return null;
    Object.assign(event, patch, { updatedAt: new Date().toISOString() });
    return event;
  }

  async delete(userId: string, id: string) {
    const before = this.events.length;
    this.events = this.events.filter((e) => !(e.id === id && e.userId === userId));
    return this.events.length < before;
  }
}

/** Returns whatever the test sets, like Claude would. */
export class FakeExtractor implements EventExtractor {
  next: unknown | null = null;
  calls: { text: string; nowLocal: string; timezone: string }[] = [];

  async extract(text: string, ctx: { nowLocal: string; timezone: string }) {
    this.calls.push({ text, nowLocal: ctx.nowLocal, timezone: ctx.timezone });
    return this.next;
  }
}

/** A complete draft for "Schedule a meeting with Rahul tomorrow at 3 PM for one hour". */
export function rahulMeetingDraft(overrides: Partial<RawEventDraft> = {}): RawEventDraft {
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

// Fixed "now": 3 Dec 2026, 00:34 in India (2 Dec 19:04 UTC).
export class FakeSummarizer {
  next: unknown = { headline: 'A calm day with one meeting at 3 PM.', priorities: [{ title: 'Team sync', why: 'starts at 3 PM' }, { title: 'Made-up event', why: 'not real' }], tip: 'Use the free morning for deep work.' };
  calls: { events: number; nowLocal: string }[] = [];
  async summarize(req: { events: unknown[] }, ctx: { nowLocal: string }) {
    this.calls.push({ events: req.events.length, nowLocal: ctx.nowLocal });
    return this.next;
  }
}

export const FIXED_NOW = new Date('2026-12-02T19:04:00.000Z');

export function buildTestApp() {
  const repo = new InMemoryEventRepository();
  const extractor = new FakeExtractor();
  const summarizer = new FakeSummarizer();
  const app = createApp({
    verifyToken: fakeVerifier,
    eventRepositoryFactory: () => repo,
    eventExtractor: extractor,
    daySummarizer: summarizer,
    defaultTimezone: 'Asia/Kolkata',
    clock: () => FIXED_NOW,
  });
  return { app, repo, extractor, summarizer };
}

export const auth = (token = TOKEN_A) => ({ Authorization: `Bearer ${token}` });
