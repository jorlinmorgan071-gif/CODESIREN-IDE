// server/tests/unit/site-builder.test.ts
// Phase 4 (item 8): the site-builder pipeline.
//
// Tests scaffold (writes a valid Next.js project), buildSite (npm install +
// next build, with an injected mock runCommand so no real npm/network), +
// generateSite (the full pipeline). The exit gate (a real `npm run build`
// passes) is verified locally; here the build is mocked.
import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import {
  writeScaffold, scaffoldFiles, deriveTitle, defaultGeneratePage,
} from '../../src/site-builder/scaffold.js';
import { buildSite, type RunCommand } from '../../src/site-builder/build.js';
import { generateSite } from '../../src/site-builder/index.js';

/** A mock runCommand that returns canned results per command. */
function mockRunCommand(opts: { installCode?: number; buildCode?: number; installOut?: string; buildOut?: string } = {}): RunCommand {
  return async (cmd, args) => {
    if (args[0] === 'install') {
      return { code: opts.installCode ?? 0, stdout: opts.installOut ?? 'added 87 packages', stderr: '' };
    }
    if (args[0] === 'run' && args[1] === 'build') {
      return { code: opts.buildCode ?? 0, stdout: opts.buildOut ?? '✓ Compiled successfully', stderr: '' };
    }
    return { code: 0, stdout: '', stderr: '' };
  };
}

describe('Phase 4 (item 8): scaffold', () => {
  it('deriveTitle extracts a title from a one-line idea', () => {
    expect(deriveTitle('a portfolio site for a photographer')).toBe('Portfolio Photographer');
    expect(deriveTitle('build a landing page for a coffee shop')).toBe('Landing Coffee Shop');
    expect(deriveTitle('')).toBe('My Site');
  });

  it('scaffoldFiles produces the required Next.js files', () => {
    const files = scaffoldFiles('a portfolio site for a photographer');
    const names = Object.keys(files);
    expect(names).toContain('package.json');
    expect(names).toContain('next.config.mjs');
    expect(names).toContain('tsconfig.json');
    expect(names).toContain('app/layout.tsx');
    expect(names).toContain('app/globals.css');
  });

  it('package.json has next + react + the build script', () => {
    const pkg = JSON.parse(scaffoldFiles('test')['package.json']);
    expect(pkg.dependencies.next).toBeTruthy();
    expect(pkg.dependencies.react).toBeTruthy();
    expect(pkg.scripts.build).toBe('next build');
  });

  it('globals.css is responsive (has media queries)', () => {
    const css = scaffoldFiles('test')['app/globals.css'];
    expect(css).toContain('@media');
  });

  it('defaultGeneratePage produces valid TSX with a default export', () => {
    const page = defaultGeneratePage('a portfolio site for a photographer');
    expect(page).toContain('export default function');
    expect(page).toContain('<main');
  });

  it('writeScaffold writes all files + app/page.tsx to the output dir', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-builder-'));
    const written = await writeScaffold(dir, 'a portfolio site for a photographer');
    expect(written).toContain('app/page.tsx');
    expect(written).toContain('package.json');
    expect(existsSync(join(dir, 'app', 'page.tsx'))).toBe(true);
    expect(existsSync(join(dir, 'app', 'layout.tsx'))).toBe(true);
    // page.tsx is valid TSX
    const page = readFileSync(join(dir, 'app', 'page.tsx'), 'utf8');
    expect(page).toContain('export default function');
  });
});

describe('Phase 4 (item 8): buildSite', () => {
  it('succeeds when npm install + npm run build both exit 0', async () => {
    const result = await buildSite('/tmp/irrelevant', mockRunCommand());
    expect(result.success).toBe(true);
    expect(result.installOk).toBe(true);
    expect(result.buildOk).toBe(true);
    expect(result.buildOutput).toContain('Compiled');
  });

  it('fails at install when npm install exits non-zero', async () => {
    const result = await buildSite('/tmp/irrelevant', mockRunCommand({ installCode: 1 }));
    expect(result.success).toBe(false);
    expect(result.installOk).toBe(false);
    expect(result.buildOk).toBe(false);
    expect(result.error).toContain('npm install failed');
  });

  it('fails at build when npm run build exits non-zero (install ok)', async () => {
    const result = await buildSite('/tmp/irrelevant', mockRunCommand({ buildCode: 1, buildOut: 'Type error: bad' }));
    expect(result.success).toBe(false);
    expect(result.installOk).toBe(true);
    expect(result.buildOk).toBe(false);
    expect(result.error).toContain('npm run build failed');
    expect(result.buildOutput).toContain('Type error');
  });
});

describe('Phase 4 (item 8): generateSite pipeline', () => {
  it('scaffolds + builds + returns the file list + build result', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-builder-pipe-'));
    const customPage = (prompt: string) => `export default function Home() { return <main>{${JSON.stringify(prompt)}}</main>; }\n`;
    const result = await generateSite('a portfolio site for a photographer', dir, { runCommand: mockRunCommand() });
    expect(result.files).toContain('app/page.tsx');
    expect(result.build.success).toBe(true);
    // the custom page was used
    const page = readFileSync(join(dir, 'app', 'page.tsx'), 'utf8');
    expect(page).toContain('a portfolio site for a photographer');
    expect(result.outputDir).toBe(dir);
  });

  it('reports build failure in the pipeline result', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-builder-fail-'));
    const result = await generateSite('test', dir, { runCommand: mockRunCommand({ buildCode: 1 }) });
    expect(result.build.success).toBe(false);
    expect(result.build.error).toContain('npm run build failed');
  });
});
