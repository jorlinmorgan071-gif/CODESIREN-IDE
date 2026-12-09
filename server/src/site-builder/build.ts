// server/src/site-builder/build.ts
// Phase 4 (item 8): build the scaffolded Next.js site — `npm install` then
// `npm run build`. The runCommand is injectable so the build can be tested
// without a real npm/network (the test injects a mock that returns success).
//
// Exit gate: "a site generated from a prompt passes npm run build."

import { execFile } from 'node:child_process';

/** An injectable command runner (cwd-scoped). Returns exit code + output. */
export type RunCommand = (
  cmd: string,
  args: string[],
  opts: { cwd: string },
) => Promise<{ code: number; stdout: string; stderr: string }>;

/** Default runner: uses child_process.execFile. */
export const defaultRunCommand: RunCommand = (cmd, args, opts) =>
  new Promise((resolve) => {
    execFile(cmd, args, { cwd: opts.cwd, maxBuffer: 10 * 1024 * 1024, shell: process.platform === 'win32' }, (err, stdout, stderr) => {
      const code = err ? ((err as NodeJS.ErrnoException).code ?? 1) : 0;
      resolve({ code: typeof code === 'number' ? code : 1, stdout: stdout ?? '', stderr: stderr ?? '' });
    });
  });

export interface BuildResult {
  success: boolean;
  installOk: boolean;
  buildOk: boolean;
  installOutput: string;
  buildOutput: string;
  durationMs: number;
  error?: string;
}

/** Run `npm install` then `npm run build` in the output dir. */
export async function buildSite(outputDir: string, runCommand: RunCommand = defaultRunCommand): Promise<BuildResult> {
  const start = Date.now();
  // 1. npm install (no-audit/no-fund for speed + deterministic output)
  const install = await runCommand('npm', ['install', '--no-audit', '--no-fund'], { cwd: outputDir });
  const installOk = install.code === 0;
  if (!installOk) {
    return {
      success: false, installOk, buildOk: false,
      installOutput: install.stdout + install.stderr, buildOutput: '',
      durationMs: Date.now() - start, error: `npm install failed (exit ${install.code})`,
    };
  }
  // 2. npm run build (next build)
  const build = await runCommand('npm', ['run', 'build'], { cwd: outputDir });
  const buildOk = build.code === 0;
  return {
    success: buildOk, installOk, buildOk,
    installOutput: install.stdout + install.stderr,
    buildOutput: build.stdout + build.stderr,
    durationMs: Date.now() - start,
    error: buildOk ? undefined : `npm run build failed (exit ${build.code})`,
  };
}
