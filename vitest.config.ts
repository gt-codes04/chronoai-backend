import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Tests never touch the real Supabase project or the Claude API:
    // they inject in-memory fakes through createApp(deps).
    env: { NODE_ENV: 'test' },
  },
});
