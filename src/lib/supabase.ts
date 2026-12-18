import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '../errors/AppError';
import type { AuthUser } from '../types/domain';

const serverOptions = { auth: { persistSession: false, autoRefreshToken: false } };

/** A Supabase client that acts as the given user, so Row Level Security applies. */
export function createUserClient(url: string, anonKey: string, accessToken: string): SupabaseClient {
  return createClient(url, anonKey, {
    ...serverOptions,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/** Checks a Supabase access token and returns its user, or throws 401. */
export type AuthVerifier = (accessToken: string) => Promise<AuthUser>;

export function createSupabaseAuthVerifier(url: string, anonKey: string): AuthVerifier {
  const client = createClient(url, anonKey, serverOptions);
  return async (accessToken) => {
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user) throw AppError.unauthorized('Invalid or expired token');
    return { id: data.user.id, email: data.user.email ?? null };
  };
}
