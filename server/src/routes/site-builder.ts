// server/src/routes/site-builder.ts
// Phase 4 (item 8): site-builder REST route.
//
//   POST /api/site-builder  — body: { prompt, outputDir? } -> scaffolds a
//   Next.js site + runs npm install + npm run build. Returns the file list +
//   build result. Requires auth.
import { Router } from 'express';
import { resolve } from 'node:path';
import { requireAuth } from '../auth/middleware.js';
import { generateSite } from '../site-builder/index.js';

export const siteBuilderRouter = Router();
siteBuilderRouter.use(requireAuth);

siteBuilderRouter.post('/', async (req, res) => {
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  if (!prompt) {
    res.status(400).json({ error: 'Body must include { prompt }.' });
    return;
  }
  const outputDir = req.body?.outputDir && typeof req.body.outputDir === 'string'
    ? resolve(String(req.body.outputDir))
    : resolve(process.cwd(), 'generated-site');
  try {
    const result = await generateSite(prompt, outputDir);
    res.json({
      ok: result.build.success,
      prompt: result.prompt,
      outputDir: result.outputDir,
      files: result.files,
      build: result.build,
    });
  } catch (err: any) {
    res.status(500).json({ error: `site-builder failed: ${err.message}` });
  }
});
