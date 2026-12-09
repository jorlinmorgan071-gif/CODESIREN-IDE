// server/tests/unit/skill-creator.test.ts
// Phase 3 (item 15): agent-authored skill generation. Tests the full flow:
// generate -> validate -> install -> invoke, with a mock LLM (so no live model
// is needed). Exit gate: "Create a skill that formats json files" produces a
// valid skill that installs + runs.
import { describe, it, expect, beforeEach } from 'vitest';
import {
  createSkillFromDescription,
  generateSkillManifest,
  validateSkillManifest,
  renderSkillMd,
  manifestToToml,
  type SkillLlm,
} from '../../src/skills/creator.js';
import { executeSkill, clearInstalledSkills, getSkill } from '../../src/skills/executor.js';
import type { SkillManifest } from '../../src/skills/manifest.js';

// A mock LLM that returns a manifest JSON for a JSON-formatter skill. Uses the
// `calculator` tool (registered in toolRegistry) so executeSkill can really run
// the step without external services.
const mockLlm: SkillLlm = async (_prompt, description) =>
  JSON.stringify({
    name: 'format-json',
    version: '0.1.0',
    description: `Formats JSON files. (${description})`,
    author: 'agent-authored',
    steps: [{ tool_name: 'calculator', arguments_template: '{"expression": "1 + 1"}', output_key: 'result' }],
    required_capabilities: [],
  });

const sampleManifest: SkillManifest = {
  name: 'format-json',
  version: '0.1.0',
  description: 'Formats JSON files.',
  author: 'agent-authored',
  steps: [{ tool_name: 'calculator', arguments_template: '{"expression": "1 + 1"}', output_key: 'result' }],
  required_capabilities: [],
};

describe('Phase 3 (item 15): skill creation — generation + validation', () => {
  it('generateSkillManifest produces a valid manifest from a description', async () => {
    const manifest = await generateSkillManifest('Create a skill that formats json files', mockLlm);
    expect(manifest.name).toBe('format-json');
    expect(manifest.description).toContain('json');
    expect(manifest.steps).toHaveLength(1);
    expect(manifest.steps[0].tool_name).toBe('calculator');
  });

  it('generateSkillManifest extracts JSON from a fenced code block', async () => {
    const fencedLlm: SkillLlm = async () => 'Here is the manifest:\n```json\n{"name":"fenced","steps":[{"tool_name":"calculator","arguments_template":"{}","output_key":"r"}]}\n```\nDone.';
    const manifest = await generateSkillManifest('test', fencedLlm);
    expect(manifest.name).toBe('fenced');
  });

  it('validateSkillManifest accepts a valid manifest', () => {
    const v = validateSkillManifest(sampleManifest);
    expect(v.valid).toBe(true);
    expect(v.issues).toEqual([]);
  });

  it('validateSkillManifest rejects an invalid manifest (no name, no steps)', () => {
    const v = validateSkillManifest({
      name: '', version: '0.1.0', description: '', author: '',
      steps: [], required_capabilities: [],
    });
    expect(v.valid).toBe(false);
    expect(v.issues.length).toBeGreaterThan(0);
    expect(v.issues.some((i) => i.includes('name'))).toBe(true);
    expect(v.issues.some((i) => i.includes('step'))).toBe(true);
  });

  it('validateSkillManifest rejects a non-kebab-case name', () => {
    const v = validateSkillManifest({ ...sampleManifest, name: 'Format JSON!' });
    expect(v.valid).toBe(false);
    expect(v.issues.some((i) => i.includes('kebab'))).toBe(true);
  });
});

describe('Phase 3 (item 15): skill creation — SKILL.md + TOML rendering', () => {
  it('renderSkillMd produces a SKILL.md with the name + description + steps', () => {
    const md = renderSkillMd(sampleManifest);
    expect(md).toContain('# Skill: format-json');
    expect(md).toContain('Formats JSON files.');
    expect(md).toContain('calculator');
  });

  it('manifestToToml produces a TOML with the name + a [[steps]] table', () => {
    const toml = manifestToToml(sampleManifest);
    expect(toml).toContain('name = "format-json"');
    expect(toml).toContain('[[steps]]');
    expect(toml).toContain('tool_name = "calculator"');
  });
});

describe('Phase 3 (item 15): skill creation — install + invoke (exit gate)', () => {
  beforeEach(() => clearInstalledSkills());

  it('createSkillFromDescription installs the skill + returns the SKILL.md + TOML', async () => {
    const result = await createSkillFromDescription('Create a skill that formats json files', mockLlm);
    expect(result.manifest.name).toBe('format-json');
    expect(result.skillMd).toContain('format-json');
    expect(result.toml).toContain('format-json');
    expect(getSkill('format-json')).toBeDefined();
  });

  it('the installed skill is invokable (executeSkill runs it)', async () => {
    await createSkillFromDescription('Create a skill that formats json files', mockLlm);
    const result = await executeSkill('format-json');
    expect(result.success).toBe(true);
    expect(result.outputs.length).toBeGreaterThan(0);
  });

  it('createSkillFromDescription throws on an invalid generated manifest (does not install)', async () => {
    const badLlm: SkillLlm = async () => JSON.stringify({ name: '', steps: [] });
    await expect(createSkillFromDescription('bad', badLlm)).rejects.toThrow(/invalid/i);
    expect(getSkill('')).toBeUndefined();
  });
});
