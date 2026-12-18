import { Router } from 'express';
import { createEventController } from '../controllers/eventController';
import { asyncHandler } from '../middleware/asyncHandler';
import { validate } from '../middleware/validate';
import type { EventRepositoryFactory } from '../repositories/eventRepository';
import {
  createEventSchema,
  eventIdParamsSchema,
  listEventsQuerySchema,
  updateEventSchema,
} from '../schemas/event.schema';

export function eventRoutes(repoFactory: EventRepositoryFactory, defaultTimezone: string): Router {
  const router = Router();
  const c = createEventController(repoFactory, defaultTimezone);

  router.get('/', validate({ query: listEventsQuerySchema }), asyncHandler(c.list));
  router.post('/', validate({ body: createEventSchema }), asyncHandler(c.create));
  router.get('/:id', validate({ params: eventIdParamsSchema }), asyncHandler(c.get));
  router.patch('/:id', validate({ params: eventIdParamsSchema, body: updateEventSchema }), asyncHandler(c.update));
  router.delete('/:id', validate({ params: eventIdParamsSchema }), asyncHandler(c.remove));

  return router;
}
