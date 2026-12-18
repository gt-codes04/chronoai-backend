import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { parseEventRequestSchema, type ParseEventRequest } from '../ai/draftSchema';
import type { EventExtractor } from '../ai/types';
import { asyncHandler } from '../middleware/asyncHandler';
import { validate } from '../middleware/validate';
import { AiSchedulingService } from '../services/aiSchedulingService';
import { daySummaryRequestSchema, daySummarySchema, type DaySummarizer, type DaySummaryRequest } from '../ai/daySummary';
import { AppError } from '../errors/AppError';
import { getLocalParts, isValidTimeZone, localDateTimeString } from '../utils/timezone';

export function aiRoutes(extractor: EventExtractor, defaultTimezone: string, clock?: () => Date, summarizer?: DaySummarizer): Router {
  const router = Router();
  const service = new AiSchedulingService(extractor, defaultTimezone, clock);

  // Each AI call costs money, so limit it per user (auth runs before this).
  const aiLimiter = rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => req.user?.id ?? 'anonymous',
    message: { error: { code: 'RATE_LIMITED', message: 'Too many AI requests. Please wait a minute.' } },
  });

  router.post(
    '/parse-event',
    aiLimiter,
    validate({ body: parseEventRequestSchema }),
    asyncHandler(async (_req, res) => {
      const { text, timezone } = res.locals.validated.body as ParseEventRequest;
      res.json({ data: await service.parse(text, timezone) });
    }),
  );

  // A short AI plan for one day. The app sends that day's events; nothing is saved.
  router.post(
    '/daily-summary',
    aiLimiter,
    validate({ body: daySummaryRequestSchema }),
    asyncHandler(async (_req, res) => {
      const body = res.locals.validated.body as DaySummaryRequest;
      if (!summarizer) throw new AppError(503, 'AI_NOT_CONFIGURED', 'The AI assistant is not switched on yet. Add ANTHROPIC_API_KEY to .env.');
      const tz = body.timezone ?? defaultTimezone;
      if (!isValidTimeZone(tz)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request', [{ path: 'timezone', message: 'Must be an IANA time zone' }]);
      }
      const now = (clock ?? (() => new Date()))();
      const raw = await summarizer.summarize(body, { nowLocal: localDateTimeString(now, tz), weekday: getLocalParts(now, tz).weekday, timezone: tz });
      const parsed = daySummarySchema.safeParse(raw);
      if (!parsed.success) {
        console.error('[ai] unexpected day summary shape:', parsed.success ? '' : parsed.error.issues);
        throw new AppError(502, 'AI_INVALID_RESPONSE', 'The AI returned an unexpected answer. Please try again.');
      }
      // Keep only priorities that name a real event from the request.
      const titles = new Set(body.events.map((e) => e.title.toLowerCase()));
      const priorities = parsed.data.priorities.filter((p) => titles.has(p.title.toLowerCase()));
      res.json({ data: { ...parsed.data, priorities } });
    }),
  );

  return router;
}
