import type { Request, Response } from 'express';
import type { EventRepositoryFactory } from '../repositories/eventRepository';
import type { CreateEventInput, ListEventsQuery, UpdateEventInput } from '../schemas/event.schema';
import { EventService } from '../services/eventService';

// Controllers translate HTTP <-> service calls. No business rules live here.
export function createEventController(repoFactory: EventRepositoryFactory, defaultTimezone: string) {
  const serviceFor = (req: Request) =>
    new EventService(repoFactory(req.accessToken as string), req.user!.id, defaultTimezone);

  return {
    async list(req: Request, res: Response) {
      const query = res.locals.validated.query as ListEventsQuery;
      const { items, total } = await serviceFor(req).list(query);
      res.json({ data: items, meta: { total, limit: query.limit, offset: query.offset } });
    },

    async get(req: Request, res: Response) {
      const { id } = res.locals.validated.params as { id: string };
      res.json({ data: await serviceFor(req).get(id) });
    },

    async create(req: Request, res: Response) {
      const body = res.locals.validated.body as CreateEventInput;
      const event = await serviceFor(req).create(body);
      res.status(201).location(`/api/v1/events/${event.id}`).json({ data: event });
    },

    async update(req: Request, res: Response) {
      const { id } = res.locals.validated.params as { id: string };
      const body = res.locals.validated.body as UpdateEventInput;
      res.json({ data: await serviceFor(req).update(id, body) });
    },

    async remove(req: Request, res: Response) {
      const { id } = res.locals.validated.params as { id: string };
      await serviceFor(req).remove(id);
      res.status(204).send();
    },
  };
}
