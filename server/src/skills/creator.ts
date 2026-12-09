// server/src/skills/creator.ts
// Phase 3 (item 15): agent-authored skill generation.
//
// From a natural-language description, draft a SKILL.md, convert it to a
// manifest (the TOML-equivalent install format), validate against the manifest
// schema, and install it. The skill is then invokable via executeSkill.
//
// Flow: generateSkillManifest(description) -> validateSkillManifest -> installSkill.
// The LLM call is dependency-injected (SkillLlm) so the flow is testable without
// a live model — the test passes a mock llm that returns a fixed manifest JSON.
//
// Exit gate: "Create a skill that formats json files" produces a valid skill
// that installs + runs.

import { modelRouter } from '../orchestration/model-router.js';
import { installSkill } from './executor.js';
import type { SkillManifest, SkillStep } from './manifest.js';
import type { AgentDomain } from '../types.js';

/** An LLM call that takes the author prompt + the user description + returns
 * the raw model output (expected to contain a manifest JSON object). Injected
 * so the creation flow is testable without a live model. */
export type SkillLlm = (prompt: string, description: string) => Promise<string>;

export interface AuthoredSkill {
  manifest: SkillManifest;
  /** The SKILL.md (markdown doc) rendered from the manifest. */
  skillMd: string;
  /** The TOML manifest serialization (the install format). */
  toml: string;
}

const SKILL_AUTHOR_DOMAIN: AgentDomain = 'EXTENSION';

const SKILL_AUTHOR_PROMPT = `You are a skill author for Code Siren. Given a description, produce a skill manifest as a JSON object.
The manifest shape:
{
  "name": "<kebab-case-name>",
  "version": "0.1.0",
  "description": "<one-line description>",
  "author": "agent-authored",
  "steps": [{ "tool_name": "<a registered tool>", "arguments_template": "<json-with-mustache>", "output_key": "<key>" }],
  "required_capabilities": []
}
Registered tools include: calculator, code_interpreter. Each step's arguments_template is a JSON string with optional mustache placeholders (e.g. '{"expression": "1 + 1"}'). Return ONLY the JSON object.`;

/** Default LLM: calls modelRouter.stream with the author prompt + description. */
const defaultLlm: SkillLlm = async (prompt, description) => {
  const chunks: string[] = [];
  for await (const chunk of modelRouter.stream({
    agentId: 'skill-creator',
    domain: SKILL_AUTHOR_DOMAIN,
    messages: [
      { role: 'system', content: prompt },
      { role: 'user', content: description },
    ],
    temperature: 0.2,
    maxTokens: 1024,
    executionMode: 'single-shot',
  })) {
    chunks.push(chunk.delta ?? '');
  }
  return chunks.join('');
};

/** Extract the first JSON object from a model output (handles ```json fences
 * + surrounding prose). */
function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) return text.slice(start, end + 1);
  return text.trim();
}

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'agent-skill';
}

function normalizeStep(step: Partial<SkillStep>): SkillStep {
  return {
    tool_name: String(step.tool_name ?? ''),
    arguments_template: String(step.arguments_template ?? '{}'),
    output_key: String(step.output_key ?? 'result'),
  };
}

function normalizeManifest(parsed: Partial<SkillManifest>, description: string): SkillManifest {
  return {
    name: (parsed.name ?? slugify(description)).trim(),
    version: parsed.version ?? '0.1.0',
    description: parsed.description ?? description,
    author: parsed.author ?? 'agent-authored',
    steps: Array.isArray(parsed.steps) ? parsed.steps.map(normalizeStep) : [],
    required_capabilities: Array.isArray(parsed.required_capabilities) ? parsed.required_capabilities : [],
  };
}

/** Generate a SkillManifest from a description via the LLM. */
export async function generateSkillManifest(description: string, llm: SkillLlm = defaultLlm): Promise<SkillManifest> {
  const raw = await llm(SKILL_AUTHOR_PROMPT, description);
  const parsed = JSON.parse(extractJson(raw)) as Partial<SkillManifest>;
  return normalizeManifest(parsed, description);
}

/** Validate a manifest against the schema. Returns { valid, issues }. */
export function validateSkillManifest(manifest: SkillManifest): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!manifest.name || !/^[a-z0-9-]+$/.test(manifest.name)) issues.push('name must be kebab-case');
  if (!manifest.description) issues.push('description is required');
  if (!Array.isArray(manifest.steps) || manifest.steps.length === 0) issues.push('at least one step is required');
  for (const [i, step] of (manifest.steps ?? []).entries()) {
    if (!step.tool_name) issues.push(`step ${i}: tool_name is required`);
    if (!step.output_key) issues.push(`step ${i}: output_key is required`);
  }
  return { valid: issues.length === 0, issues };
}

/** Render a SKILL.md (markdown doc) from the manifest. */
export function renderSkillMd(manifest: SkillManifest): string {
  const steps = manifest.steps
    .map((s, i) => `${i + 1}. **${s.tool_name}** -> \`${s.output_key}\` (args: \`${s.arguments_template}\`)`)
    .join('\n');
  return `# Skill: ${manifest.name}

${manifest.description}

- **Version:** ${manifest.version}
- **Author:** ${manifest.author}

## Steps

${steps}

## Required Capabilities

${manifest.required_capabilities.join(', ') || 'none'}
`;
}

/** Serialize the manifest as TOML (the install format). */
export function manifestToToml(manifest: SkillManifest): string {
  const steps = manifest.steps
    .map((s) => `[[steps]]\ntool_name = "${s.tool_name}"\noutput_key = "${s.output_key}"\narguments_template = '${s.arguments_template.replace(/'/g, "\\'")}'`)
    .join('\n\n');
  return `name = "${manifest.name}"
version = "${manifest.version}"
description = "${manifest.description}"
author = "${manifest.author}"

${steps}

required_capabilities = [${manifest.required_capabilities.map((c) => `"${c}"`).join(', ')}]
`;
}

/**
 * Create + install a skill from a description. Generates the manifest via the
 * LLM, validates it against the schema, and installs it. Returns the authored
 * skill (manifest + SKILL.md + TOML). Throws if the generated manifest is
 * invalid (so a bad generation never installs a broken skill).
 *
 * Per the plan, user approval is required before install — the caller (a route
 * or agent action) gates this behind Ghost Mode approval before invoking.
 */
export async function createSkillFromDescription(description: string, llm: SkillLlm = defaultLlm): Promise<AuthoredSkill> {
  const manifest = await generateSkillManifest(description, llm);
  const validation = validateSkillManifest(manifest);
  if (!validation.valid) {
    throw new Error(`Generated skill is invalid: ${validation.issues.join('; ')}`);
  }
  installSkill(manifest);
  return {
    manifest,
    skillMd: renderSkillMd(manifest),
    toml: manifestToToml(manifest),
  };
}
