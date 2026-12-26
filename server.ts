import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import { fileURLToPath } from 'url';
import { apiRouter } from './src/server/routes.ts';
import { initSocketServer } from './src/server/socket.ts';
import { initRawWebSocketServer } from './src/server/wsServer.ts';
import { startDemoSimulator } from './src/server/demoSimulator.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  app.set('trust proxy', 1);
  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Avoid 404 noise for browser favicon probes
  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  // Mount REST API before Vite/SPA fallback
  app.use('/api', apiRouter);

  // Unknown API routes must always return JSON 404 instead of SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Initialize Socket.IO and raw WebSocket (/ws) on the shared HTTP server
  initSocketServer(server);
  initRawWebSocketServer(server);

  const isProd = process.env['NODE_ENV'] === 'production';

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    // Ensure SPA routes serve index.html cleanly
    app.get('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/') || req.originalUrl.startsWith('/socket.io')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf-8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        next(err);
      }
    });
  }

  // Global error handler so unhandled route errors return clean JSON/status
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('Unhandled server error:', err);
      if (res.headersSent) return;
      if (req.originalUrl.startsWith('/api/')) {
        res.status(500).json({ error: 'Internal server error.' });
        return;
      }
      res.status(500).send('Something went wrong. Please refresh the page.');
    }
  );

  const port = Number(process.env['PORT'] ?? 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Krikbuzz Live listening on http://0.0.0.0:${port}`);
    startDemoSimulator();
  });
}

startServer().catch((err) => {
  console.error('Failed to start Krikbuzz Live server:', err);
  process.exit(1);
});
