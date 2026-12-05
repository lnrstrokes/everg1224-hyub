import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import app from './api/index.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Files that must never be rewritten to index.html and must carry the right MIME type.
const PWA_STATIC_FILES: Record<string, string> = {
  'sw.js': 'application/javascript; charset=utf-8',
  'manifest.webmanifest': 'application/manifest+json; charset=utf-8',
  'offline.html': 'text/html; charset=utf-8',
};

async function startServer() {
  // Mount Vite middleware in development (dynamically imported so production/Vercel never loads vite)
  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const staticPath = path.resolve(__dirname, 'dist');

    // Serve the PWA entry points explicitly, before the SPA catch-all, so a
    // service worker is never answered with index.html (which would break
    // registration with a MIME-type error).
    for (const [file, contentType] of Object.entries(PWA_STATIC_FILES)) {
      app.get(`/${file}`, (_req, res) => {
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        if (file === 'sw.js') res.setHeader('Service-Worker-Allowed', '/');
        res.sendFile(path.resolve(staticPath, file));
      });
    }

    app.use(express.static(staticPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(staticPath, 'index.html'));
    });
  }

  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Evergreen Intel Engine running on port ${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export default app;
