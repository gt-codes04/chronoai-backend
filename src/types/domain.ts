// Shapes shared across layers. The API uses camelCase; the database uses snake_case.

export type EventCategory = 'work' | 'personal' | 'health' | 'social';

export interface CalendarEvent {
  id: string;
  userId: string;
  title: string;
  description: string;
  location: string | null;
  startsAt: string; // ISO 8601, UTC
  endsAt: string;
  allDay: boolean;
  timezone: string;
  category: EventCategory;
  color: string | null;
  recurrenceRule: string | null; // RFC 5545 RRULE, e.g. FREQ=WEEKLY;BYDAY=MO
  reminderMinutes: number[];
  attendees: string[];
  createdAt: string;
  updatedAt: string;
}

/** Fields a client may set when creating an event. */
export interface NewEvent {
  title: string;
  description: string;
  location: string | null;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
  category: EventCategory;
  color: string | null;
  recurrenceRule: string | null;
  reminderMinutes: number[];
  attendees: string[];
}

export type EventPatch = Partial<NewEvent>;

export interface EventListFilters {
  from?: string;
  to?: string;
  category?: EventCategory;
  limit: number;
  offset: number;
}

export interface AuthUser {
  id: string;
  email: string | null;
}
