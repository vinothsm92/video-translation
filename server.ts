import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import https from 'https';
import http from 'http';
import { URL } from 'url';
import { resolveInstagramVideo } from './server/instagramResolver.ts';
import { processVideoOnServer, translateSummaryOnServer } from './server/geminiBackend.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Middlewares: CORS and high-limit body parser for media base64
  app.use(cors());
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ extended: true, limit: '100mb' }));

  // 1. Gemini Video & Audio Processing API
  app.post('/api/gemini/process-video', async (req, res) => {
    try {
      const { input, type, mimeType, videoDuration, model } = req.body || {};
      if (!input || !type) {
        return res.status(400).json({ error: 'Missing input or type parameter' });
      }

      const result = await processVideoOnServer(input, type, mimeType, videoDuration, model);
      return res.json(result);
    } catch (err: any) {
      console.error('Error in /api/gemini/process-video:', err);
      return res.status(500).json({ error: err.message || 'Error processing video with Gemini' });
    }
  });

  // 2. Gemini Summary Translation API
  app.post('/api/gemini/translate-summary', async (req, res) => {
    try {
      const { text, targetLang, model } = req.body || {};
      if (!text || !targetLang) {
        return res.status(400).json({ error: 'Missing text or targetLang parameter' });
      }

      const translatedText = await translateSummaryOnServer(text, targetLang, model);
      return res.json({ translatedText });
    } catch (err: any) {
      console.error('Error in /api/gemini/translate-summary:', err);
      return res.status(500).json({ error: err.message || 'Error translating summary with Gemini' });
    }
  });

  // 3. Instagram Video Link Resolver API
  app.post('/api/resolve-instagram', async (req, res) => {
    try {
      const { url, rapidApiKey } = req.body || {};
      if (!url) {
        return res.status(400).json({ success: false, error: 'Instagram URL is required' });
      }

      const result = await resolveInstagramVideo(url, rapidApiKey);
      return res.status(result.success ? 200 : 400).json(result);
    } catch (err: any) {
      console.error('Error in /api/resolve-instagram:', err);
      return res.status(500).json({ success: false, error: err.message || 'Server error resolving Instagram URL' });
    }
  });

  // 4. Video Streaming Proxy API (bypasses CORS for direct CDN videos)
  app.get('/api/proxy-video', (req, res) => {
    const targetVideoUrl = req.query.url as string;
    if (!targetVideoUrl) {
      return res.status(400).send('Missing target video url');
    }

    const pipeStream = (target: string, maxRedirects = 5) => {
      if (maxRedirects <= 0) {
        return res.status(502).send('Too many redirects');
      }

      try {
        const parsed = new URL(target);
        const client = parsed.protocol === 'https:' ? https : http;

        const proxyReq = client.get(
          target,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
              'Referer': 'https://www.instagram.com/',
              'Accept': '*/*',
              ...(req.headers.range ? { Range: req.headers.range } : {}),
            },
          },
          (proxyRes) => {
            if (proxyRes.statusCode && proxyRes.statusCode >= 300 && proxyRes.statusCode < 400 && proxyRes.headers.location) {
              const redirectUrl = new URL(proxyRes.headers.location, target).toString();
              return pipeStream(redirectUrl, maxRedirects - 1);
            }

            res.statusCode = proxyRes.statusCode || 200;
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Content-Type', proxyRes.headers['content-type'] || 'video/mp4');
            if (proxyRes.headers['content-length']) {
              res.setHeader('Content-Length', proxyRes.headers['content-length']);
            }
            if (proxyRes.headers['accept-ranges']) {
              res.setHeader('Accept-Ranges', proxyRes.headers['accept-ranges']);
            }
            if (proxyRes.headers['content-range']) {
              res.setHeader('Content-Range', proxyRes.headers['content-range']);
            }
            proxyRes.pipe(res);
          }
        );

        proxyReq.on('error', (e) => {
          res.status(502).send('Proxy streaming error: ' + e.message);
        });
      } catch (err: any) {
        res.status(500).send('Invalid URL: ' + err.message);
      }
    };

    pipeStream(targetVideoUrl);
  });

  // Health check endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', serverTime: new Date().toISOString() });
  });

  // Vite dev middleware or production static serving
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
