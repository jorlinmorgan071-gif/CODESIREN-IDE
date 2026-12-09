// server/src/site-builder/scaffold.ts
// Phase 4 (item 8): scaffold a runnable Next.js (app-router) project from a
// one-line idea. Writes a complete project (package.json, configs, layout,
// global responsive CSS, + a generated page.tsx) to an output dir, ready for
// `npm install` + `npm run build`.
//
// The page.tsx is produced by an injectable generatePage(prompt) function —
// the default derives a responsive landing page from the prompt (deterministic,
// valid TSX, so the build always passes); the test injects a mock; production
// can wire the frontend/ui-designer LLM agents.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** A function that produces the app/page.tsx content from the prompt. May be
 * sync (template) or async (LLM-backed); writeScaffold awaits either. */
export type GeneratePage = (prompt: string) => string | Promise<string>;

/** Derive a human title from a one-line idea (e.g. "a portfolio site for a
 * photographer" -> "Portfolio Photographer"). Drops filler words (articles,
 * "site/website/page", connectors, leading verbs) so the title captures the
 * meaningful subject. */
export function deriveTitle(prompt: string): string {
  const stopwords = /\b(a|an|the|for|of|with|and|to|site|website|page|build|make|create)\b/gi;
  const clean = prompt.trim().replace(stopwords, '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'My Site';
  const words = clean.split(' ').slice(0, 6).map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return words.join(' ') || 'My Site';
}

/** Default page generator: a responsive landing page derived from the prompt.
 * Deterministic + valid TSX — the build always passes. Uses CSS classes from
 * globals.css (responsive via media queries). */
export const defaultGeneratePage: GeneratePage = (prompt) => {
  const title = deriveTitle(prompt);
  const tagline = prompt.trim();
  return `export default function Home() {
  return (
    <main className="page">
      <section className="hero">
        <h1>${title}</h1>
        <p className="tagline">${tagline}</p>
        <a className="cta" href="#features">Learn more</a>
      </section>
      <section id="features" className="features">
        <div className="card"><h3>Fast</h3><p>Built on Next.js for speed and SEO.</p></div>
        <div className="card"><h3>Responsive</h3><p>Looks great on phone, tablet, and desktop.</p></div>
        <div className="card"><h3>Yours</h3><p>Generated from your idea, ready to customize.</p></div>
      </section>
      <footer className="footer"><p>&copy; {new Date().getFullYear()} ${title}</p></footer>
    </main>
  );
}
`;
};

/** All scaffold files (except page.tsx, which comes from generatePage). */
export function scaffoldFiles(prompt: string): Record<string, string> {
  const title = deriveTitle(prompt);
  return {
    'package.json': JSON.stringify({
      name: 'generated-site',
      version: '0.1.0',
      private: true,
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      dependencies: { next: '^14.2.5', react: '^18.3.1', 'react-dom': '^18.3.1' },
      devDependencies: { typescript: '^5.4.5', '@types/node': '^20.12.12', '@types/react': '^18.3.3', '@types/react-dom': '^18.3.0' },
    }, null, 2),
    'next.config.mjs': `/** @type {import('next').NextConfig} */
const nextConfig = { reactStrictMode: true };
export default nextConfig;
`,
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        target: 'ES2022', lib: ['dom', 'dom.iterable', 'ES2022'], allowJs: true,
        skipLibCheck: true, strict: true, noEmit: true, esModuleInterop: true, module: 'esnext',
        moduleResolution: 'bundler', resolveJsonModule: true, isolatedModules: true, jsx: 'preserve',
        incremental: true, paths: { '@/*': ['./*'] }, plugins: [{ name: 'next' }],
      },
      include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts'],
      exclude: ['node_modules'],
    }, null, 2),
    'next-env.d.ts': `/// <reference types="next" />
/// <reference types="next/image-types/global" />
// NOTE: This file should not be edited — see https://nextjs.org/docs/app/api-reference/config/typescript for details.
`,
    'app/layout.tsx': `import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = { title: ${JSON.stringify(title)}, description: ${JSON.stringify(prompt)} };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
    'app/globals.css': `:root { --bg: #0a0a0a; --fg: #fafafa; --muted: #a1a1aa; --accent: #6366f1; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--fg); line-height: 1.6; }
.page { max-width: 1100px; margin: 0 auto; padding: 0 1rem; }
.hero { min-height: 70vh; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 1rem; padding: 2rem 1rem; }
.hero h1 { font-size: clamp(2rem, 6vw, 4rem); line-height: 1.1; }
.tagline { color: var(--muted); font-size: clamp(1rem, 2.5vw, 1.5rem); max-width: 40ch; }
.cta { background: var(--accent); color: #fff; padding: 0.75rem 1.5rem; border-radius: 0.5rem; text-decoration: none; font-weight: 600; }
.cta:hover { filter: brightness(1.1); }
.features { display: grid; grid-template-columns: 1fr; gap: 1rem; padding: 2rem 1rem; }
.card { background: #141414; border: 1px solid #222; border-radius: 0.75rem; padding: 1.5rem; }
.card h3 { margin-bottom: 0.5rem; color: var(--accent); }
.card p { color: var(--muted); }
.footer { text-align: center; color: var(--muted); padding: 2rem 1rem; border-top: 1px solid #222; margin-top: 2rem; }
/* Responsive: 2 columns on tablet, 3 on desktop */
@media (min-width: 640px) { .features { grid-template-columns: repeat(2, 1fr); } }
@media (min-width: 1024px) { .features { grid-template-columns: repeat(3, 1fr); } }
`,
  };
}

/** Write the full Next.js scaffold to outputDir. Returns the list of written
 * file paths (relative to outputDir). page.tsx comes from generatePage (awaited
 * so async generators like llmGeneratePage + sync generators like
 * defaultGeneratePage both work). */
export async function writeScaffold(outputDir: string, prompt: string, generatePage: GeneratePage = defaultGeneratePage): Promise<string[]> {
  const files = scaffoldFiles(prompt);
  const written: string[] = [];
  for (const [rel, content] of Object.entries(files)) {
    const path = join(outputDir, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, content, 'utf8');
    written.push(rel);
  }
  // The generated page.
  const pagePath = join(outputDir, 'app', 'page.tsx');
  mkdirSync(join(pagePath, '..'), { recursive: true });
  writeFileSync(pagePath, await generatePage(prompt), 'utf8');
  written.push('app/page.tsx');
  return written;
}
