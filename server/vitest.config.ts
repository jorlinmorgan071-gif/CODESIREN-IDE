// vitest.config.ts
import { defineConfig } from 'vitest/config';

// Set required env vars for tests (config.ts validates on import)
process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret-at-least-32-chars-long';
process.env.OLLAMA_HOST = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434';
process.env.OLLAMA_DEFAULT_MODEL = process.env.OLLAMA_DEFAULT_MODEL ?? 'llama3.2';
process.env.NODE_ENV = 'test';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/db/migrations/**', 'src/types.ts', 'scripts/**'],
      // Phase 5 (item 3): coverage gate — a regression floor set just below the
      // current coverage (47.22% lines / 46.35% stmts / 42.25% branches / 50.33%
      // functions, measured on 1316 tests). The floor prevents coverage from
      // dropping; the P5 target is 60% (6/10) — raise these thresholds as
      // coverage grows. Run: npm run test:coverage
      thresholds: {
        statements: 42,
        functions: 46,
        branches: 38,
        lines: 43,
      },
    },
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
