import { z } from 'zod';
import { RRULE_PATTERN } from '../utils/rrule';
import { isValidTimeZone } from '../utils/timezone';

// Request validation for the events API. Unknown fields are rejected (.strict())
// so typos like "startAt" fail loudly instead of being silently ignored.

const isoDateTime = z
  .string()
  .datetime({ offset: true, message: 'Must be an ISO 8601 date-time, e.g. 2026-12-04T15:00:00+05:30' })
  .transform((v) => new Date(v).toISOString()); // store everything in UTC

export const categorySchema = z.enum(['work', 'personal', 'health', 'social']);

const eventFields = {
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: z.string().trim().max(2000),
  location: z.string().trim().max(300).nullable(),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  allDay: z.boolean(),
  timezone: z.string().refine(isValidTimeZone, 'Must be an IANA time zone, e.g. Asia/Kolkata'),
  category: categorySchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Must be a hex colour like #3B82F6').nullable(),
  recurrenceRule: z.string().max(500).regex(RRULE_PATTERN, 'Must be an RRULE like FREQ=WEEKLY;BYDAY=MO').nullable(),
  reminderMinutes: z.array(z.number().int().min(0).max(40320)).max(10, 'At most 10 reminders'),
  attendees: z.array(z.string().trim().min(1).max(200)).max(50, 'At most 50 attendees'),
};

export const createEventSchema = z
  .object({
    title: eventFields.title,
    description: eventFields.description.default(''),
    location: eventFields.location.default(null),
    startsAt: eventFields.startsAt,
    endsAt: eventFields.endsAt,
    allDay: eventFields.allDay.default(false),
    timezone: eventFields.timezone.optional(), // filled with the server default when missing
    category: eventFields.category.default('personal'),
    color: eventFields.color.default(null),
    recurrenceRule: eventFields.recurrenceRule.default(null),
    reminderMinutes: eventFields.reminderMinutes.default([]),
    attendees: eventFields.attendees.default([]),
  })
  .strict()
  .refine((e) => new Date(e.endsAt) > new Date(e.startsAt), {
    message: 'endsAt must be after startsAt',
    path: ['endsAt'],
  });

export const updateEventSchema = z
  .object(eventFields)
  .partial()
  .strict()
  .refine((e) => Object.keys(e).length > 0, { message: 'Send at least one field to update' });

export const listEventsQuerySchema = z
  .object({
    from: isoDateTime.optional(),
    to: isoDateTime.optional(),
    category: categorySchema.optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
  .refine((q) => !q.from || !q.to || new Date(q.from) <= new Date(q.to), {
    message: '"from" must be before "to"',
    path: ['from'],
  });

export const eventIdParamsSchema = z.object({
  id: z.string().uuid('Event id must be a UUID'),
});

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;
