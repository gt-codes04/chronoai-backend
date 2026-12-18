import { z } from 'zod';
import { isValidTimeZone } from '../utils/timezone';

// Every environment variable the server needs, validated once at startup.
// If anything is missing or malformed the server refuses to start, instead of
// failing later on a user's request.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(20, 'SUPABASE_ANON_KEY looks too short (use the anon / publishable key)'),
  // Optional until Day 15: without it the server runs and the AI endpoint says "not switched on yet".
  ANTHROPIC_API_KEY: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().startsWith('sk-ant-', 'ANTHROPIC_API_KEY should start with sk-ant-').optional(),
  ),
  ANTHROPIC_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  DEFAULT_TIMEZONE: z.string().refine(isValidTimeZone, 'DEFAULT_TIMEZONE must be an IANA time zone').default('UTC'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}\nSee .env.example.`);
  }
  return parsed.data;
}
