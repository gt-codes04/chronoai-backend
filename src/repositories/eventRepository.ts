import type { CalendarEvent, EventListFilters, EventPatch, NewEvent } from '../types/domain';

// The data-access contract. Services depend on this interface, not on Supabase,
// so the database can be swapped (or faked in tests) without touching business logic.
// Every method takes the userId: a user can only ever reach their own rows.
export interface EventRepository {
  list(userId: string, filters: EventListFilters): Promise<{ items: CalendarEvent[]; total: number }>;
  findById(userId: string, id: string): Promise<CalendarEvent | null>;
  create(userId: string, input: NewEvent): Promise<CalendarEvent>;
  update(userId: string, id: string, patch: EventPatch): Promise<CalendarEvent | null>;
  delete(userId: string, id: string): Promise<boolean>;
}

/** Builds a repository for one request, scoped to that user's access token. */
export type EventRepositoryFactory = (accessToken: string) => EventRepository;
