import { AppError } from '../errors/AppError';
import type { EventRepository } from '../repositories/eventRepository';
import type { CreateEventInput, ListEventsQuery, UpdateEventInput } from '../schemas/event.schema';
import type { CalendarEvent, NewEvent } from '../types/domain';

// Business rules for events. Controllers handle HTTP; this layer decides what
// is allowed; the repository talks to the database.
export class EventService {
  constructor(
    private readonly repo: EventRepository,
    private readonly userId: string,
    private readonly defaultTimezone: string,
  ) {}

  list(query: ListEventsQuery) {
    return this.repo.list(this.userId, query);
  }

  async get(id: string): Promise<CalendarEvent> {
    const event = await this.repo.findById(this.userId, id);
    if (!event) throw AppError.notFound('Event');
    return event;
  }

  create(input: CreateEventInput): Promise<CalendarEvent> {
    const event: NewEvent = { ...input, timezone: input.timezone ?? this.defaultTimezone };
    return this.repo.create(this.userId, event);
  }

  async update(id: string, patch: UpdateEventInput): Promise<CalendarEvent> {
    // A patch may change only one end of the time range, so check the result
    // against the stored event before saving.
    if (patch.startsAt !== undefined || patch.endsAt !== undefined) {
      const current = await this.get(id);
      const startsAt = patch.startsAt ?? current.startsAt;
      const endsAt = patch.endsAt ?? current.endsAt;
      if (new Date(endsAt) <= new Date(startsAt)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request', [
          { path: 'endsAt', message: 'endsAt must be after startsAt' },
        ]);
      }
    }
    const updated = await this.repo.update(this.userId, id, patch);
    if (!updated) throw AppError.notFound('Event');
    return updated;
  }

  async remove(id: string): Promise<void> {
    const deleted = await this.repo.delete(this.userId, id);
    if (!deleted) throw AppError.notFound('Event');
  }
}
