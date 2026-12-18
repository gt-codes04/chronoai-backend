import type { RequestHandler } from 'express';
import { AppError } from '../errors/AppError';
import type { AuthVerifier } from '../lib/supabase';

/**
 * Requires "Authorization: Bearer <Supabase access token>".
 * The mobile app gets this token from Supabase Auth when the user signs in.
 * On success, req.user and req.accessToken are set for later handlers.
 */
export function requireAuth(verify: AuthVerifier): RequestHandler {
  return async (req, _res, next) => {
    try {
      const header = req.headers.authorization ?? '';
      const match = header.match(/^Bearer\s+(.+)$/i);
      if (!match) throw AppError.unauthorized('Missing "Authorization: Bearer <token>" header');
      const token = match[1].trim();
      req.user = await verify(token);
      req.accessToken = token;
      next();
    } catch (err) {
      next(err instanceof AppError ? err : AppError.unauthorized('Invalid or expired token'));
    }
  };
}
