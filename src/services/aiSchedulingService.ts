import { rawEventDraftSchema } from '../ai/draftSchema';
import { normalizeDraft } from '../ai/normalizeDraft';
import type { EventExtractor } from '../ai/types';
import { AppError } from '../errors/AppError';
import { createEventSchema } from '../schemas/event.schema';
import { getLocalParts, isValidTimeZone, localDateTimeString } from '../utils/timezone';

/**
 * Natural-language scheduling, step by step:
 *  1. Claude extracts the event as structured JSON (tool use).
 *  2. The JSON shape is validated (zod).
 *  3. Dates, times, durations and repeats are checked and normalised.
 *  4. The result is checked against the same rules as POST /events.
 *  5. Nothing is saved. The app shows the draft; only when the user confirms
 *     does it send `eventPayload` to POST /api/v1/events.
 */
export class AiSchedulingService {
  constructor(
    private readonly extractor: EventExtractor,
    private readonly defaultTimezone: string,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async parse(text: string, timezone?: string) {
    const tz = timezone ?? this.defaultTimezone;
    if (!isValidTimeZone(tz)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request', [
        { path: 'timezone', message: 'Must be an IANA time zone, e.g. Asia/Kolkata' },
      ]);
    }

    const now = this.clock();
    const raw = await this.extractor.extract(text, {
      timezone: tz,
      nowLocal: localDateTimeString(now, tz),
      weekday: getLocalParts(now, tz).weekday,
    });

    if (raw === null) {
      throw new AppError(
        422,
        'NOT_A_SCHEDULING_REQUEST',
        'I couldn\'t find an event to schedule. Try something like "Lunch with Priya on Friday at 1 PM".',
      );
    }

    const shape = rawEventDraftSchema.safeParse(raw);
    if (!shape.success) {
      console.error('[ai] unexpected draft shape:', shape.error.issues);
      throw new AppError(502, 'AI_INVALID_RESPONSE', 'The AI returned an unexpected answer. Please rephrase and try again.');
    }

    const result = normalizeDraft(shape.data, tz, now);
    const { draft } = result;

    // Only a complete draft gets a ready-to-save payload, and only if it passes
    // exactly the same validation the events API applies.
    let eventPayload = null;
    if (result.missingFields.length === 0 && draft.startsAt && draft.endsAt) {
      const candidate = {
        title: draft.title,
        description: draft.description,
        location: draft.location,
        startsAt: draft.startsAt,
        endsAt: draft.endsAt,
        allDay: draft.allDay,
        timezone: draft.timezone,
        category: draft.category,
        recurrenceRule: draft.recurrenceRule,
        attendees: draft.attendees,
        reminderMinutes: draft.allDay ? [] : [15],
      };
      const checked = createEventSchema.safeParse(candidate);
      if (checked.success) eventPayload = candidate;
      else result.warnings.push(...checked.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
    }

    return {
      status: eventPayload ? ('needs_confirmation' as const) : ('needs_more_info' as const),
      draft,
      missingFields: result.missingFields,
      questions: result.questions,
      warnings: result.warnings,
      assumptions: result.assumptions,
      eventPayload,
      confirm: eventPayload ? { method: 'POST', path: '/api/v1/events' } : null,
    };
  }
}
