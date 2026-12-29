import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SHEET_PAGE_URL =
  'https://script.google.com/macros/s/AKfycbyDEWwtB4FDJBLBJKbYCnmCYQrdGpUlEF6J9TOo12cy2eDrGjEYGVmyS3DaDTrgWg15/exec?page=sheet&env=staging';

function extractSheetMainHtml(rawGasHtml: string): string | null {
  const initMatch = rawGasHtml.match(/goog\.script\.init\("([\s\S]*?)"\s*,/);
  if (!initMatch) {
    return null;
  }

  const unescapedJson = JSON.parse(
    '"' + initMatch[1].replace(/\\x([0-9a-fA-F]{2})/g, (_, hex: string) => '\\u00' + hex) + '"'
  );
  const payload = JSON.parse(unescapedJson) as { userHtml?: unknown };
  if (typeof payload.userHtml !== 'string') {
    return null;
  }

  const userHtml = payload.userHtml;
  const mainMatch = userHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (!mainMatch) {
    return null;
  }

  return mainMatch[1];
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.get('/api/sheet-html', async (_req, res) => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const upstream = await fetch(SHEET_PAGE_URL, {
        redirect: 'follow',
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        res.status(502).json({ ok: false, error: `Upstream HTTP ${upstream.status}` });
        return;
      }

      const rawHtml = await upstream.text();
      const mainHtml = extractSheetMainHtml(rawHtml);
      if (!mainHtml) {
        res.status(502).json({ ok: false, error: 'Unable to extract Logger Sheet content.' });
        return;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, html: mainHtml });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load Logger Sheet';
      res.status(502).json({ ok: false, error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use('/ClearWater-Dosing-App', express.static(distDir));
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not Found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ClearWater Dosing server running on http://localhost:${PORT}`);
  });
}

startServer();
