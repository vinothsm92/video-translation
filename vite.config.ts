import path from 'path';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import https from 'https';
import http from 'http';
import { URL } from 'url';
import { resolveInstagramVideo } from './server/instagramResolver';

function instagramServerPlugin(): Plugin {
  return {
    name: 'instagram-server-plugin',
    configureServer(server) {
      // 1. Resolve Instagram Video API
      server.middlewares.use('/api/resolve-instagram', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Method not allowed' }));
          return;
        }

        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', async () => {
          try {
            const { url, rapidApiKey } = JSON.parse(body || '{}');
            if (!url) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ success: false, error: 'Instagram URL is required' }));
              return;
            }

            const result = await resolveInstagramVideo(url, rapidApiKey);
            res.statusCode = result.success ? 200 : 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(result));
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ success: false, error: err.message || 'Server error resolving Instagram URL' }));
          }
        });
      });

      // 2. Video Streaming Proxy API (bypasses CORS for direct CDN videos)
      server.middlewares.use('/api/proxy-video', (req, res) => {
        const reqUrl = new URL(req.url || '', `http://${req.headers.host}`);
        const targetVideoUrl = reqUrl.searchParams.get('url');

        if (!targetVideoUrl) {
          res.statusCode = 400;
          res.end('Missing target video url');
          return;
        }

        const pipeStream = (target: string, maxRedirects = 5) => {
          if (maxRedirects <= 0) {
            res.statusCode = 502;
            res.end('Too many redirects');
            return;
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
              res.statusCode = 502;
              res.end('Proxy streaming error: ' + e.message);
            });
          } catch (err: any) {
            res.statusCode = 500;
            res.end('Invalid URL: ' + err.message);
          }
        };

        pipeStream(targetVideoUrl);
      });
    },
  };
}

export default defineConfig(() => {
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [react(), instagramServerPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
