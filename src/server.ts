import 'dotenv/config';
import { ClaudeEventExtractor } from './ai/claudeEventExtractor';
import { ClaudeDaySummarizer } from './ai/daySummary';
import type { EventExtractor } from './ai/types';
import { createApp } from './app';
import { loadEnv } from './config/env';
import { AppError } from './errors/AppError';
import { createSupabaseAuthVerifier, createUserClient } from './lib/supabase';
import { SupabaseEventRepository } from './repositories/supabaseEventRepository';

// Wires the real services together and starts listening.
const env = loadEnv();

// Until an Anthropic key is added (Day 15), the AI endpoint politely says it's off.
const aiOff: EventExtractor = {
  extract: async () => {
    throw new AppError(503, 'AI_NOT_CONFIGURED', 'The AI assistant is not switched on yet. Add ANTHROPIC_API_KEY to .env.');
  },
};

const app = createApp({
  verifyToken: createSupabaseAuthVerifier(env.SUPABASE_URL, env.SUPABASE_ANON_KEY),
  eventRepositoryFactory: (accessToken) =>
    new SupabaseEventRepository(createUserClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, accessToken)),
  eventExtractor: env.ANTHROPIC_API_KEY ? new ClaudeEventExtractor(env.ANTHROPIC_API_KEY, env.ANTHROPIC_MODEL) : aiOff,
  daySummarizer: env.ANTHROPIC_API_KEY ? new ClaudeDaySummarizer(env.ANTHROPIC_API_KEY, env.ANTHROPIC_MODEL) : undefined,
  defaultTimezone: env.DEFAULT_TIMEZONE,
  corsOrigins: env.CORS_ORIGINS,
});

const server = app.listen(env.PORT, () => {
  console.log(`ChronoAI API listening on http://localhost:${env.PORT}/api/v1 (${env.NODE_ENV})`);
  console.log(`Health check: http://localhost:${env.PORT}/api/v1/health`);
  console.log(`AI assistant: ${env.ANTHROPIC_API_KEY ? 'on' : 'off (add ANTHROPIC_API_KEY on Day 15)'}`);
});

// Finish in-flight requests before exiting (e.g. on redeploy).
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`${signal} received, shutting down...`);
    server.close(() => process.exit(0));
  });
}
