// server/tests/unit/run3b-search-notice-text.test.ts
// Step 3b — the no-key search notice must point at the real place to add a
// Tavily key: "Settings → API Hub → Tool API → Tavily". The old text said
// "Model Router", but that screen lists only LLM providers — a user hunting
// for a Tavily field there finds nothing.
//
// Asserts the text in every place the notice is produced:
//   1. SearchProviderNotConfiguredError message (web_search tool surfaces it)
//   2. The tier1-chat webSearch context block (chat toggle, no key)
//   3. The web_search tool's description (catalog/prompt text)
//   4. The Tavily 401 hint (invalid key, not just missing)
// And asserts the old wrong wording is gone from all of them.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SearchProviderNotConfiguredError } from '../../src/orchestration/search-provider.js';

const EXPECTED = 'Settings → API Hub → Tool API → Tavily';

function readSrc(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), 'utf8');
}

describe('3b — no-key search notice points at Settings → API Hub → Tool API → Tavily', () => {
  it('SearchProviderNotConfiguredError message names the right screen', () => {
    const err = new SearchProviderNotConfiguredError('tavily');
    expect(err.message).toContain(EXPECTED);
    expect(err.message).not.toContain('Model Router');
    expect(err.name).toBe('SearchProviderNotConfiguredError');
    expect(err.providerId).toBe('tavily');
  });

  it('tier1-chat webSearch no-key context names the right screen', () => {
    const src = readSrc('src/orchestrator/tier1-chat.ts');
    const m = src.match(/\[Web search unavailable[^\]]*\]/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain(EXPECTED);
    expect(m![0]).not.toContain('Model Router');
  });

  it('web_search tool description names the right screen (no Model Router)', async () => {
    const { toolRegistry } = await import('../../src/agents/_shared/tool-registry.js');
    const tool = toolRegistry.get('web_search');
    expect(tool).toBeDefined();
    expect(tool!.description).toContain(EXPECTED);
    expect(tool!.description).not.toContain('Model Router');
  });

  it('Tavily 401 hint names the right screen', () => {
    const src = readSrc('src/orchestration/search-provider.ts');
    const m = src.match(/missing or invalid API key\.[^']*'/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain(EXPECTED);
  });

  it('the no-key web_search result surfaces the new message end-to-end', async () => {
    // No Tavily key in the registry/env for this unit run → the tool returns
    // the notConfigured result carrying the error text verbatim.
    const { toolRegistry } = await import('../../src/agents/_shared/tool-registry.js');
    const prevKey = process.env.TAVILY_API_KEY;
    delete process.env.TAVILY_API_KEY;
    try {
      const result = await toolRegistry.execute('web_search', { query: 'anything' });
      expect(result.success).toBe(false);
      expect((result.meta as { notConfigured?: boolean })?.notConfigured).toBe(true);
      expect(result.content).toContain(EXPECTED);
      expect(result.content).not.toContain('Model Router');
    } finally {
      if (prevKey !== undefined) process.env.TAVILY_API_KEY = prevKey;
    }
  });
});
