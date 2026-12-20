import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { applySecurityHeaders } from './server/security.ts';
import { apiRouter } from './server/routes/api.ts';
import { store } from './server/store.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function bootstrap(): Promise<void> {
  await store.initMongo();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(applySecurityHeaders);
  app.use(express.json({ limit: '1mb' }));

  // Mount API routes
  app.use('/api', apiRouter);

  // Unknown API endpoints return JSON 404
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Centralized error handler (avoid leaking stack traces)
  app.use(
    (
      err: Error & { status?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err.type === 'entity.too.large') {
        res.status(413).json({ error: 'Request payload is too large.' });
        return;
      }
      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({ error: 'Malformed JSON body.' });
        return;
      }
      res.status(err.status || 500).json({ error: 'An unexpected server error occurred.' });
    }
  );

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VeriRoll server listening on http://localhost:${PORT} (${isProd ? 'production' : 'development'})`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start VeriRoll server:', err);
  process.exit(1);
});
