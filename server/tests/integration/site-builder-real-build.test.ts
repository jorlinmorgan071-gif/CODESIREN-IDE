// server/tests/integration/site-builder-real-build.test.ts
// Phase 4 (item 8) exit-gate verification: generate a REAL Next.js site from a
// prompt + run `npm install` + `npm run build`. Gated behind RUN_REAL_BUILD=1
// (network + slow) — skipped in CI. Run locally:
//   RUN_REAL_BUILD=1 npx vitest run tests/integration/site-builder-real-build.test.ts
import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateSite } from '../../src/site-builder/index.js';

const RUN = process.env.RUN_REAL_BUILD === '1';

describe.skipIf(!RUN)('Phase 4 (item 8) exit gate: real site build', () => {
  it('generates a site from a prompt + npm install + npm run build passes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-builder-real-'));
    const result = await generateSite('a portfolio site for a photographer', dir);
    // scaffold wrote the project
    expect(result.files).toContain('app/page.tsx');
    expect(result.files).toContain('package.json');
    // npm install succeeded
    expect(result.build.installOk).toBe(true);
    // npm run build (next build) succeeded — the exit gate
    expect(result.build.buildOk).toBe(true);
    expect(result.build.success).toBe(true);
    expect(result.build.buildOutput).toMatch(/compiled|route|generating/i);
  }, 300000);  // 5 min timeout for npm install + next build
});
