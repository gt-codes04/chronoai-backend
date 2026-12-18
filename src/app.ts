import cors from 'cors';
import express, { Router, type Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import type { DaySummarizer } from './ai/daySummary';
import type { EventExtractor } from './ai/types';
import type { AuthVerifier } from './lib/supabase';
import { requireAuth } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import type { EventRepositoryFactory } from './repositories/eventRepository';
import { aiRoutes } from './routes/ai.routes';
import { eventRoutes } from './routes/event.routes';

/** Everything the app needs from the outside world. Tests pass fakes. */
export interface AppDependencies {
  verifyToken: AuthVerifier;
  eventRepositoryFactory: EventRepositoryFactory;
  eventExtractor: EventExtractor;
  /** Optional: powers POST /ai/daily-summary. */
  daySummarizer?: DaySummarizer;
  defaultTimezone: string;
  corsOrigins?: string[];
  clock?: () => Date;
}

export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // correct client IPs behind Render/Railway/Fly proxies
  app.use(helmet());
  app.use(cors({ origin: deps.corsOrigins?.length ? deps.corsOrigins : false }));
  app.use(express.json({ limit: '100kb' }));
  app.use(
    rateLimit({
      windowMs: 15 * 60_000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' } },
    }),
  );

  const api = Router();

  // Public
  api.get('/health', (_req, res) => {
    res.json({ data: { status: 'ok', time: new Date().toISOString() } });
  });

  // Everything below requires a signed-in user.
  const auth = requireAuth(deps.verifyToken);

  api.get('/me', auth, (req, res) => {
    res.json({ data: req.user });
  });
  api.use('/events', auth, eventRoutes(deps.eventRepositoryFactory, deps.defaultTimezone));
  api.use('/ai', auth, aiRoutes(deps.eventExtractor, deps.defaultTimezone, deps.clock, deps.daySummarizer));

  app.use('/api/v1', api);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
