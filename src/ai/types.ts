// Types for the natural-language scheduling feature.

/** Exactly what Claude returns through the create_event_draft tool. */
export interface RawEventDraft {
  title: string;
  description: string;
  date: string | null; // YYYY-MM-DD in the user's time zone
  start_time: string | null; // HH:MM, 24-hour
  end_time: string | null; // HH:MM, 24-hour
  duration_minutes: number | null;
  all_day: boolean;
  location: string | null;
  attendees: string[];
  category: 'work' | 'personal' | 'health' | 'social';
  recurrence_rule: string | null;
  assumptions: string[];
  clarification_questions: string[];
}

export interface ExtractionContext {
  timezone: string;
  /** Current local date and time in that zone, e.g. "2026-12-03 00:34". */
  nowLocal: string;
  weekday: string;
}

/** Anything that can turn text into a RawEventDraft (Claude in production, a fake in tests). */
export interface EventExtractor {
  /** Returns null when the text isn't a scheduling request. */
  extract(text: string, ctx: ExtractionContext): Promise<unknown | null>;
}

/** The validated, normalised draft the app shows for confirmation. */
export interface EventDraft {
  title: string;
  description: string;
  location: string | null;
  attendees: string[];
  category: 'work' | 'personal' | 'health' | 'social';
  allDay: boolean;
  timezone: string;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  startsAt: string | null; // ISO, UTC
  endsAt: string | null;
  recurrenceRule: string | null;
}

export type DraftField = 'title' | 'date' | 'startTime';

export interface NormalizedDraft {
  draft: EventDraft;
  missingFields: DraftField[];
  questions: string[];
  warnings: string[];
  assumptions: string[];
}
