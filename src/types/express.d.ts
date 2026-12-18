import type { AuthUser } from './domain';

// Adds the authenticated user and their access token to Express requests.
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      accessToken?: string;
    }
  }
}

export {};
