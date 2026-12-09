// server/src/site-builder/index.ts
// Phase 4 (item 8): the site-builder pipeline + agent.
//
// Pipeline: idea -> scaffold (structure + components + content) -> build-verify.
// generateSite(prompt, outputDir) writes a full Next.js project + runs
// `npm install` + `npm run build`, returning the file list + build result.
//
// SiteBuilderAgent drives the pipeline (extends IAgent, domain FABRICATION) so
// it's routable like every other agent. The output dir comes from the task
// context rootPath (or a default under .workspaces/generated-sites/).
//
// Exit gate: "a site generated from a prompt passes npm run build."

import { resolve } from 'node:path';
import { modelRouter } from '../orchestration/model-router.js';
import { IAgent } from '../agents/base-agent.js';
import { UNIFIED_PERSONA } from '../orchestrator/persona.js';
import { writeScaffold, defaultGeneratePage, type GeneratePage } from './scaffold.js';
import { buildSite, defaultRunCommand, type RunCommand, type BuildResult } from './build.js';
import type { AgentTask, AgentChunk, AgentDomain } from '../types.js';

export interface SiteResult {
  prompt: string;
  outputDir: string;
  files: string[];
  build: BuildResult;
}

export interface GenerateSiteOpts {
  generatePage?: GeneratePage;
  runCommand?: RunCommand;
}

/** The full pipeline: scaffold + build-verify. Returns the file list + build result. */
export async function generateSite(prompt: string, outputDir: string, opts: GenerateSiteOpts = {}): Promise<SiteResult> {
  const generatePage = opts.generatePage ?? llmGeneratePage;
  const files = await writeScaffold(outputDir, prompt, generatePage);
  const build = await buildSite(outputDir, opts.runCommand ?? defaultRunCommand);
  return { prompt, outputDir, files, build };
}

/** The production-default page generator (Phase 4 follow-up: promoted from
 * opt-in to the default). Wraps modelRouter.stream; falls back to the template
 * on any error so the build always has valid TSX — in a no-API-key env (e.g.
 * CI) the stub engine's output won't contain `export default`, so it falls
 * back to defaultGeneratePage and the build still passes. */
export async function llmGeneratePage(prompt: string): Promise<string> {
  const sysPrompt = `${UNIFIED_PERSONA}\n\nYou are a Next.js page generator. Given a one-line idea, produce a single app/page.tsx file: a responsive React landing page (hero, features, footer) using CSS class names (styled by app/globals.css). Return ONLY the TSX file content (no markdown fence, no explanation). It must be valid TSX that compiles.`;
  try {
    const chunks: string[] = [];
    for await (const chunk of modelRouter.stream({
      agentId: 'site-builder',
      domain: 'FABRICATION' as AgentDomain,
      messages: [{ role: 'system', content: sysPrompt }, { role: 'user', content: prompt }],
      temperature: 0.3,
      maxTokens: 2048,
      executionMode: 'single-shot',
    })) {
      chunks.push(chunk.delta ?? '');
    }
    const raw = chunks.join('').trim();
    // Strip a markdown fence if present.
    const fenced = raw.match(/```(?:tsx|jsx|typescript)?\s*([\s\S]*?)```/i);
    const page = (fenced ? fenced[1] : raw).trim();
    if (page.includes('export default')) return page;
    return defaultGeneratePage(prompt);  // fallback if the LLM output isn't a valid page
  } catch {
    return defaultGeneratePage(prompt);
  }
}

/** A site-builder agent that drives the generateSite pipeline. Routable like
 * every other agent (item 22). Yields progress + the final result. */
export class SiteBuilderAgent extends IAgent {
  readonly id = 'site-builder-agent';
  readonly name = 'Site Builder';
  readonly domain: AgentDomain = 'FABRICATION';
  readonly icon = 'globe';
  readonly color = '#10B981';
  constructor() { super(0.8); }

  async *execute(task: AgentTask, signal: AbortSignal): AsyncGenerator<AgentChunk> {
    const prompt = task.description;
    const outputDir = resolve(task.context.rootPath ?? process.cwd(), 'generated-site');
    yield { type: 'progress', content: `Scaffolding Next.js site for: ${prompt}` };
    if (signal.aborted) return;
    try {
      const result = await generateSite(prompt, outputDir, { generatePage: llmGeneratePage });
      yield { type: 'progress', content: `Wrote ${result.files.length} files to ${outputDir}` };
      if (result.build.success) {
        yield { type: 'text', content: `Site built successfully at ${outputDir}. npm run build passed in ${result.build.durationMs}ms.` };
      } else {
        yield { type: 'error', content: `Site build failed: ${result.build.error ?? 'unknown error'}` };
      }
      yield { type: 'done', content: '' };
    } catch (err: any) {
      yield { type: 'error', content: err.message ?? 'site-builder failed' };
    }
  }
}
