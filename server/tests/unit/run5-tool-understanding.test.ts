// server/tests/unit/run5-tool-understanding.test.ts
// Run 5 directive: "Tool understanding (fast, reliable)"
//
//   - ReAct puts the whole tool registry into the prompt. With MCP servers
//     connected this grows very large and models choose worse.
//   - Keep 3 to 5 core tools loaded and add a search_tools tool that
//     returns only matching tools, for every provider.
//   - Give every tool: what it does, when to use it, when not to, one
//     example input.
//   - codeact.ts has its own parseAction that stops input at a blank line.
//     Make both strategies share one parser.
//   - Test: with 250 registered tools, the prompt stays under a set size
//     and the right tool is found.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { toolRegistry, formatToolCatalog, type Tool } from '../../src/agents/_shared/tool-registry.js';
import { buildReactSystemPrompt } from '../../src/orchestration/strategies/react.js';
import { buildCodeActSystemPrompt } from '../../src/orchestration/strategies/codeact.js';
import { parseAction } from '../../src/orchestration/strategies/action-parser.js';

// ── Shared parser ───────────────────────────────────────────────────────

describe('Run 5 — one parser shared by both strategies', () => {
  it('react and codeact import the SAME parseAction (no duplicate implementations)', async () => {
    const reactSrc = await import('node:fs').then((fs) =>
      fs.readFileSync('src/orchestration/strategies/react.ts', 'utf8'));
    const codeactSrc = await import('node:fs').then((fs) =>
      fs.readFileSync('src/orchestration/strategies/codeact.ts', 'utf8'));
    expect(reactSrc).toContain("from './action-parser.js'");
    expect(codeactSrc).toContain("from './action-parser.js'");
    // Neither defines its own readJsonObject/parseAction body anymore
    expect(reactSrc).not.toContain('function parseAction(');
    expect(codeactSrc).not.toContain('function parseAction(');
  });

  it('parses pretty-printed multi-line JSON (the codeact blank-line bug is gone)', () => {
    const [action, input] = parseAction(
      'Action: write\nAction Input: {\n  "path": "a.ts",\n  "content": "x"\n}',
    )!;
    expect(action).toBe('write');
    expect(JSON.parse(input)).toEqual({ path: 'a.ts', content: 'x' });
  });

  it('parses single-line input and tolerates missing Action Input', () => {
    expect(parseAction('Action: t\nAction Input: {"a":1}')).toEqual(['t', '{"a":1}']);
    expect(parseAction('Action: t')).toEqual(['t', '{}']);
  });
});

// ── Core tools + search_tools ───────────────────────────────────────────

describe('Run 5 — core tools + search_tools keep prompts small', () => {
  const MANY = 250;
  const registered: string[] = [];

  beforeEach(() => {
    // Register 250 throwaway tools to simulate a large registry (MCP etc.)
    for (let i = 0; i < MANY; i++) {
      const name = `bulk_tool_${i}`;
      registered.push(name);
      try {
        toolRegistry.register({
          name,
          description: `Bulk tool #${i} for load testing. Args: { "i": ${i} }`,
          whenToUse: `Use when task #${i} appears.`,
          whenNotToUse: 'Not for general use.',
          example: { i },
          async execute() {
            return { name, content: `bulk ${i}`, success: true };
          },
        });
      } catch { /* already registered (test re-run) */ }
    }
  });

  afterEach(() => {
    for (const name of registered.splice(0)) {
      delete (toolRegistry as any).tools[name];
    }
  });

  it('strategy prompts stay under a set size with 250 tools registered', () => {
    // Production path: strategies build prompts WITHOUT an explicit tools
    // argument, so the core-tools default (≤5 + search_tools) applies.
    const reactPrompt = buildReactSystemPrompt({ systemPrompt: 'base' });
    const codeactPrompt = buildCodeActSystemPrompt({ systemPrompt: 'base' });

    // The catalog in the prompt must be the CORE tools only (≤5) + search_tools —
    // not all 250. Set size: 4000 chars for the tool section.
    const MAX_PROMPT_TOOLS_CHARS = 4000;
    for (const p of [reactPrompt, codeactPrompt]) {
      const toolsSection = p.split('contracts:')[1] ?? p;
      expect(toolsSection.length).toBeLessThan(MAX_PROMPT_TOOLS_CHARS);
      // The right tool IS findable — via search_tools being listed
      expect(p).toContain('search_tools');
      // …and bulk tools are NOT in the prompt
      expect(p).not.toContain('bulk_tool_100');
    }
  });

  it('search_tools returns only matching tools from the registry', async () => {
    const search = toolRegistry.get('search_tools');
    expect(search).toBeDefined();

    const r = await search!.execute({ query: 'bulk_tool_42' });
    expect(r.success).toBe(true);
    const parsed = JSON.parse(r.content) as Tool[];
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBeLessThan(5);
    expect(parsed.some((t) => t.name === 'bulk_tool_42')).toBe(true);
    // Non-matching bulk tools are NOT returned
    expect(parsed.some((t) => t.name === 'bulk_tool_0')).toBe(false);
  });

  it('search_tools with a vague query returns the core tools, still small', async () => {
    const r = await toolRegistry.execute('search_tools', { query: '' });
    expect(r.success).toBe(true);
    const parsed = JSON.parse(r.content) as Tool[];
    expect(parsed.length).toBeLessThanOrEqual(8);
  });
});

// ── Tool documentation contract ─────────────────────────────────────────

describe('Run 5 — every tool documents what/when/when-not/example', () => {
  it('formatToolCatalog renders whenToUse/whenNotToUse/example when present', () => {
    const catalog = formatToolCatalog([
      {
        name: 'demo',
        description: 'Does X.',
        whenToUse: 'Use for X tasks.',
        whenNotToUse: 'Not for Y.',
        example: { a: 1 },
        async execute() {
          return { name: 'demo', content: '', success: true };
        },
      },
    ]);
    expect(catalog).toContain('Use for X tasks.');
    expect(catalog).toContain('Not for Y.');
    expect(catalog).toContain('"a":1');
  });

  it('all CORE tools in the registry carry the four documentation fields', () => {
    const core = toolRegistry.list().filter((t) => (t as any).isCore);
    expect(core.length).toBeGreaterThanOrEqual(3);
    expect(core.length).toBeLessThanOrEqual(5);
    for (const t of core) {
      expect(t.whenToUse).toBeTruthy();
      expect(t.whenNotToUse).toBeTruthy();
      expect(t.example).toBeTruthy();
      expect(t.description).toBeTruthy();
    }
  });
});
