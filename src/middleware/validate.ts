import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';

interface Schemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

/**
 * Validates (and cleans) the request with zod before the controller runs.
 * Parsed values are stored on res.locals.validated; a ZodError goes to the
 * error handler, which turns it into a 400 with field-level details.
 */
export function validate(schemas: Schemas): RequestHandler {
  return (req, res, next) => {
    try {
      res.locals.validated = {
        body: schemas.body ? schemas.body.parse(req.body) : undefined,
        query: schemas.query ? schemas.query.parse(req.query) : undefined,
        params: schemas.params ? schemas.params.parse(req.params) : undefined,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
