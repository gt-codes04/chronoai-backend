import { z } from 'zod';

// Checks the JSON Claude returned before anything uses it. Strict tool use
// already makes Claude follow the schema, but the server never trusts an
// outside service blindly: a wrong shape becomes a clean 502, not a crash.
export const rawEventDraftSchema = z
  .object({
    title: z.string().max(500),
    description: z.string().max(5000),
    date: z.string().nullable(),
    start_time: z.string().nullable(),
    end_time: z.string().nullable(),
    duration_minutes: z.number().int().nullable(),
    all_day: z.boolean(),
    location: z.string().max(1000).nullable(),
    attendees: z.array(z.string().max(500)).max(100),
    category: z.enum(['work', 'personal', 'health', 'social']),
    recurrence_rule: z.string().max(1000).nullable(),
    assumptions: z.array(z.string().max(1000)).max(20),
    clarification_questions: z.array(z.string().max(1000)).max(10),
  })
  .strict();

export const parseEventRequestSchema = z
  .object({
    text: z.string().trim().min(3, 'Tell me what to schedule').max(500, 'Keep the request under 500 characters'),
    timezone: z.string().optional(), // validated in the service against IANA names
  })
  .strict();

export type ParseEventRequest = z.infer<typeof parseEventRequestSchema>;
