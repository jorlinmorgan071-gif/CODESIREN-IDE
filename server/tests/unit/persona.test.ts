// server/tests/unit/persona.test.ts
// Phase 3 (item 19): unified persona — the shared core every agent prepends.
// Tests the persona content + composePersonaPrompt helper + that representative
// agents across domains actually import + use UNIFIED_PERSONA in their prompt.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UNIFIED_PERSONA, composePersonaPrompt } from '../../src/orchestrator/persona.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('Phase 3 (item 19): unified persona module', () => {
  it('UNIFIED_PERSONA names the agent (Zero Two / Code Siren)', () => {
    expect(UNIFIED_PERSONA).toContain('Zero Two');
    expect(UNIFIED_PERSONA).toContain('Code Siren');
  });

  it('UNIFIED_PERSONA states the core principles that unify every agent', () => {
    expect(UNIFIED_PERSONA).toContain('Never hide or filter');
    expect(UNIFIED_PERSONA).toContain('clarifying question');
    expect(UNIFIED_PERSONA).toContain('Ghost Mode');
    expect(UNIFIED_PERSONA).toContain('preferences');
    expect(UNIFIED_PERSONA).toContain('concrete');
  });

  it('composePersonaPrompt prepends the persona to the role prompt', () => {
    const role = 'You are the Terminal Agent. Your role: propose shell commands.';
    const composed = composePersonaPrompt(role);
    expect(composed.startsWith(UNIFIED_PERSONA)).toBe(true);
    expect(composed).toContain(role);
  });

  it('composePersonaPrompt separates the persona + role with a blank line', () => {
    const composed = composePersonaPrompt('role text');
    expect(composed).toContain('\n\nrole text');
  });
});

describe('Phase 3 (item 19): agents include the unified persona', () => {
  // Spot-check representative agents across domains. The full set is 21 agents;
  // these prove the unification reached each domain (voice/code/security/
  // research/data/quality/devops).
  const agents = [
    'terminal', 'architect', 'frontend', 'security', 'research',
    'database', 'qa-tester', 'devops', 'memory', 'sentinel',
  ];

  it.each(agents)('%s agent imports + uses UNIFIED_PERSONA in its SYSTEM_PROMPT', (name) => {
    const src = readFileSync(resolve(__dirname, `../../src/agents/${name}/index.ts`), 'utf8');
    expect(src).toContain("import { UNIFIED_PERSONA } from '../../orchestrator/persona.js'");
    expect(src).toContain('${UNIFIED_PERSONA}');
  });
});
