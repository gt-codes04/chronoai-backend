import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '../errors/AppError';
import type { CalendarEvent, EventCategory, EventListFilters, EventPatch, NewEvent } from '../types/domain';
import type { EventRepository } from './eventRepository';

const TABLE = 'events';

interface EventRow {
  id: string;
  user_id: string;
  title: string;
  description: string;
  location: string | null;
  start_time: string;
  end_time: string;
  all_day: boolean;
  timezone: string;
  category: EventCategory;
  color: string | null;
  recurrence_rule: string | null;
  reminder_minutes: number[];
  attendees: string[];
  created_at: string;
  updated_at: string;
}

function toEvent(row: EventRow): CalendarEvent {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    description: row.description,
    location: row.location,
    startsAt: new Date(row.start_time).toISOString(),
    endsAt: new Date(row.end_time).toISOString(),
    allDay: row.all_day,
    timezone: row.timezone,
    category: row.category,
    color: row.color,
    recurrenceRule: row.recurrence_rule,
    reminderMinutes: row.reminder_minutes ?? [],
    attendees: row.attendees ?? [],
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

// API field -> database column
const COLUMN: Record<keyof NewEvent, keyof EventRow> = {
  title: 'title',
  description: 'description',
  location: 'location',
  startsAt: 'start_time',
  endsAt: 'end_time',
  allDay: 'all_day',
  timezone: 'timezone',
  category: 'category',
  color: 'color',
  recurrenceRule: 'recurrence_rule',
  reminderMinutes: 'reminder_minutes',
  attendees: 'attendees',
};

function toRow(input: EventPatch): Partial<EventRow> {
  const row: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) row[COLUMN[key as keyof NewEvent]] = value;
  }
  return row as Partial<EventRow>;
}

function dbError(op: string, error: { message: string; code?: string }): AppError {
  // Log the real cause on the server; never send database internals to clients.
  console.error(`[supabase] ${op} failed:`, error.code, error.message);
  return new AppError(500, 'DATABASE_ERROR', 'A database error occurred. Please try again.');
}

/**
 * Supabase implementation. The client passed in carries the user's JWT, so
 * Row Level Security enforces ownership in the database as well as the
 * explicit user_id filters below (defence in depth).
 */
export class SupabaseEventRepository implements EventRepository {
  constructor(private readonly db: SupabaseClient) {}

  async list(userId: string, f: EventListFilters) {
    let query = this.db
      .from(TABLE)
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .order('start_time', { ascending: true })
      .range(f.offset, f.offset + f.limit - 1);

    if (f.category) query = query.eq('category', f.category);
    if (f.to) query = query.lte('start_time', f.to);
    // Overlaps the range, or repeats (the app expands recurring events itself).
    if (f.from) query = query.or(`end_time.gte."${f.from}",recurrence_rule.not.is.null`);

    const { data, error, count } = await query;
    if (error) throw dbError('list', error);
    return { items: (data as EventRow[]).map(toEvent), total: count ?? 0 };
  }

  async findById(userId: string, id: string) {
    const { data, error } = await this.db.from(TABLE).select('*').eq('id', id).eq('user_id', userId).maybeSingle();
    if (error) throw dbError('findById', error);
    return data ? toEvent(data as EventRow) : null;
  }

  async create(userId: string, input: NewEvent) {
    const { data, error } = await this.db
      .from(TABLE)
      .insert({ ...toRow(input), user_id: userId })
      .select('*')
      .single();
    if (error) throw dbError('create', error);
    return toEvent(data as EventRow);
  }

  async update(userId: string, id: string, patch: EventPatch) {
    const { data, error } = await this.db
      .from(TABLE)
      .update(toRow(patch))
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw dbError('update', error);
    return data ? toEvent(data as EventRow) : null;
  }

  async delete(userId: string, id: string) {
    const { data, error } = await this.db.from(TABLE).delete().eq('id', id).eq('user_id', userId).select('id');
    if (error) throw dbError('delete', error);
    return Array.isArray(data) && data.length > 0;
  }
}
