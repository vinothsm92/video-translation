import https from 'https';
import http from 'http';
import { URL } from 'url';

export interface InstagramMediaResult {
  success: boolean;
  videoUrl?: string;
  thumbnailUrl?: string;
  title?: string;
  author?: string;
  base64Data?: string;
  mimeType?: string;
  error?: string;
}

// Extract shortcode from various Instagram URL formats
export function extractInstagramShortcode(url: string): string | null {
  try {
    const cleanUrl = url.trim().split('?')[0];
    const parsed = new URL(cleanUrl.startsWith('http') ? cleanUrl : `https://${cleanUrl}`);
    const pathname = parsed.pathname;
    const match = pathname.match(/\/(?:reel|reels|p|tv|share)\/([A-Za-z0-9_-]+)/);
    if (match && match[1]) {
      return match[1];
    }
  } catch (e) {
    const clean = url.trim().replace(/\/$/, '');
    const match = clean.match(/([A-Za-z0-9_-]{11})/);
    if (match && match[1]) {
      return match[1];
    }
  }
  return null;
}

// Helper to make HTTP/HTTPS GET/POST requests
function makeRequest(
  targetUrl: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {}
): Promise<{ statusCode: number; headers: any; body: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;

    const req = client.request(
      targetUrl,
      {
        method: options.method || 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/json',
          'Cache-Control': 'no-cache',
          ...options.headers,
        },
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const redirectUrl = new URL(res.headers.location, targetUrl).toString();
          return resolve(makeRequest(redirectUrl, options));
        }

        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve({ statusCode: res.statusCode || 200, headers: res.headers, body: data }));
      }
    );

    req.on('error', reject);
    req.setTimeout(18000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

// Download binary buffer
export function downloadBuffer(targetUrl: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;

    const req = client.get(
      targetUrl,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          'Referer': 'https://www.instagram.com/',
          'Accept': '*/*',
        },
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const redirectUrl = new URL(res.headers.location, targetUrl).toString();
          return resolve(downloadBuffer(redirectUrl));
        }

        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );

    req.on('error', reject);
    req.setTimeout(35000, () => {
      req.destroy();
      reject(new Error('Timeout downloading video stream'));
    });
  });
}

// Helper to extract nested video URL from arbitrary JSON object
function findVideoUrlInJson(obj: any): string | null {
  if (!obj) return null;
  if (typeof obj === 'string') {
    if (obj.startsWith('http') && (obj.includes('.mp4') || obj.includes('cdninstagram') || obj.includes('fbcdn.net'))) {
      return obj;
    }
    return null;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = findVideoUrlInJson(item);
      if (found) return found;
    }
  } else if (typeof obj === 'object') {
    if (obj.video_url && typeof obj.video_url === 'string') return obj.video_url;
    if (obj.download_url && typeof obj.download_url === 'string') return obj.download_url;
    if (obj.url && typeof obj.url === 'string' && (obj.url.includes('.mp4') || obj.url.includes('cdninstagram') || obj.url.includes('fbcdn.net'))) return obj.url;
    if (obj.src && typeof obj.src === 'string' && obj.src.startsWith('http')) return obj.src;

    for (const key of Object.keys(obj)) {
      const found = findVideoUrlInJson(obj[key]);
      if (found) return found;
    }
  }
  return null;
}

// METHOD: RapidAPI Multi-Provider Resolver
async function tryRapidApiResolver(
  rawUrl: string,
  rapidApiKey: string
): Promise<{ videoUrl: string; title: string; author: string; thumbnailUrl?: string } | null> {
  if (!rapidApiKey || !rapidApiKey.trim()) return null;
  const key = rapidApiKey.trim();

  const endpoints = [
    {
      host: 'instagram-reels-downloader-api.p.rapidapi.com',
      url: `https://instagram-reels-downloader-api.p.rapidapi.com/download?url=${encodeURIComponent(rawUrl)}`,
    },
    {
      host: 'instagram-downloader-download-instagram-videos-stories1.p.rapidapi.com',
      url: `https://instagram-downloader-download-instagram-videos-stories1.p.rapidapi.com/get-info-rapidapi?url=${encodeURIComponent(rawUrl)}`,
    },
    {
      host: 'instagram-bulk-scraper-latest.p.rapidapi.com',
      url: `https://instagram-bulk-scraper-latest.p.rapidapi.com/media_info_from_url?url=${encodeURIComponent(rawUrl)}`,
    },
    {
      host: 'social-media-video-downloader.p.rapidapi.com',
      url: `https://social-media-video-downloader.p.rapidapi.com/smvd/get/instagram?url=${encodeURIComponent(rawUrl)}`,
    },
    {
      host: 'instagram-downloader15.p.rapidapi.com',
      url: `https://instagram-downloader15.p.rapidapi.com/api/v1/download?url=${encodeURIComponent(rawUrl)}`,
    },
    {
      host: 'instagram-media-downloader.p.rapidapi.com',
      url: `https://instagram-media-downloader.p.rapidapi.com/rapid/post.php?url=${encodeURIComponent(rawUrl)}`,
    },
    {
      host: 'instagram-scraper-api2.p.rapidapi.com',
      url: `https://instagram-scraper-api2.p.rapidapi.com/v1/post_info?code_or_id_or_url=${encodeURIComponent(rawUrl)}`,
    }
  ];

  for (const ep of endpoints) {
    try {
      const res = await makeRequest(ep.url, {
        headers: {
          'x-rapidapi-key': key,
          'x-rapidapi-host': ep.host,
          'Accept': 'application/json',
        },
      });

      if (res.statusCode === 200) {
        const json = JSON.parse(res.body);
        // Direct handling for instagram-reels-downloader-api and similar structures
        let videoUrl: string | null = null;
        let title = json.data?.title || json.title || json.caption?.text || 'Instagram Reel';
        let author = json.data?.author || json.author?.username || json.owner?.username || 'Instagram Creator';
        let thumbnailUrl = json.data?.thumbnail || json.thumbnail || json.thumbnailUrl;

        if (json.data?.medias && Array.isArray(json.data.medias)) {
          const vidMedia = json.data.medias.find((m: any) => m.type === 'video' || (m.url && m.url.includes('.mp4')));
          if (vidMedia && vidMedia.url) {
            videoUrl = vidMedia.url;
            if (vidMedia.thumbnail) thumbnailUrl = vidMedia.thumbnail;
          }
        }

        if (!videoUrl) {
          videoUrl = findVideoUrlInJson(json);
        }

        if (videoUrl) {
          return {
            videoUrl,
            title,
            author,
            thumbnailUrl,
          };
        }
      }
    } catch (e) {
      // try next provider
    }
  }

  return null;
}

// METHOD 1: Instagram Embed Page with App Headers
async function tryEmbedMethod(shortcode: string): Promise<{ videoUrl: string; title: string; author: string; thumbnailUrl?: string } | null> {
  const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/`;
  const res = await makeRequest(embedUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'none',
      'X-IG-App-ID': '936619743392459',
    },
  });

  const html = res.body;
  let videoUrl: string | null = null;
  let thumbnailUrl: string | null = null;
  let author = 'Instagram Creator';
  let title = 'Instagram Reel';

  const videoMatch = html.match(/<video[^>]+src=["']([^"']+)["']/i) ||
                     html.match(/class=["']EmbeddedVideo["'][^>]*src=["']([^"']+)["']/i);
  if (videoMatch && videoMatch[1]) {
    videoUrl = videoMatch[1].replace(/&amp;/g, '&');
  }

  if (!videoUrl) {
    const jsonMatch = html.match(/\\?"video_url\\?":\\?"(https:[^"\\]+)\\?"/i) ||
                      html.match(/"video_url":"(https:[^"]+)"/i) ||
                      html.match(/video_url:\s*'(https:[^']+)'/i);
    if (jsonMatch && jsonMatch[1]) {
      videoUrl = jsonMatch[1].replace(/\\u0026/g, '&').replace(/\\/g, '');
    }
  }

  if (!videoUrl) {
    const vMatch = html.match(/"video_versions":\s*\[\s*\{\s*"url":\s*"(https:[^"]+)"/i);
    if (vMatch && vMatch[1]) {
      videoUrl = vMatch[1].replace(/\\u0026/g, '&').replace(/\\/g, '');
    }
  }

  const thumbMatch = html.match(/<img[^>]+class=["']EmbeddedMediaImage["'][^>]+src=["']([^"']+)["']/i) ||
                     html.match(/"display_url":"(https:[^"]+)"/i);
  if (thumbMatch && thumbMatch[1]) {
    thumbnailUrl = thumbMatch[1].replace(/&amp;/g, '&').replace(/\\u0026/g, '&').replace(/\\/g, '');
  }

  const authorMatch = html.match(/class=["']UsernameText["'][^>]*>([^<]+)<\/span>/i) ||
                      html.match(/"owner":\s*\{\s*"username":\s*"([^"]+)"/i);
  if (authorMatch && authorMatch[1]) {
    author = authorMatch[1].trim();
    title = `@${author}'s Reel`;
  }

  if (videoUrl) {
    return { videoUrl, title, author, thumbnailUrl: thumbnailUrl || undefined };
  }
  return null;
}

// METHOD 2: Instagram Direct Public Web API
async function tryDirectWebApi(shortcode: string): Promise<{ videoUrl: string; title: string; author: string; thumbnailUrl?: string } | null> {
  const apiUrl = `https://www.instagram.com/p/${shortcode}/?__a=1&__d=dis`;
  const res = await makeRequest(apiUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      'X-IG-App-ID': '936619743392459',
      'X-ASBD-ID': '129477',
      'Accept': 'application/json',
      'Sec-Fetch-Mode': 'cors',
      'Referer': `https://www.instagram.com/reel/${shortcode}/`,
    },
  });

  if (res.statusCode === 200) {
    try {
      const data = JSON.parse(res.body);
      const items = data.items || (data.graphql && [data.graphql.shortcode_media]);
      if (items && items.length > 0) {
        const item = items[0];
        const videoVersions = item.video_versions;
        const videoUrl = videoVersions?.[0]?.url || item.video_url;
        const author = item.user?.username || item.owner?.username || 'Instagram User';
        const title = item.caption?.text ? item.caption.text.slice(0, 50) : `@${author}'s Reel`;
        const thumbnailUrl = item.image_versions2?.candidates?.[0]?.url || item.display_url;

        if (videoUrl) {
          return { videoUrl, title, author, thumbnailUrl };
        }
      }
    } catch (e) {
      // ignore json parse error
    }
  }
  return null;
}

// METHOD 3: Open Multi-Mirror Resolvers
async function tryOpenCobaltResolver(rawUrl: string): Promise<{ videoUrl: string; title: string; author: string } | null> {
  const cobaltInstances = [
    'https://co.wuk.sh/api/json',
    'https://api.cobalt.tools/api/json',
    'https://cobalt-api.kwiatekm.tokyo/api/json',
  ];

  for (const endpoint of cobaltInstances) {
    try {
      const res = await makeRequest(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
        body: JSON.stringify({
          url: rawUrl,
          videoQuality: '720',
          audioFormat: 'mp3',
        }),
      });

      if (res.statusCode === 200) {
        const data = JSON.parse(res.body);
        if (data.url && (data.status === 'stream' || data.status === 'redirect' || data.status === 'success')) {
          return {
            videoUrl: data.url,
            title: data.filename || 'Instagram Video',
            author: 'Instagram Creator',
          };
        }
      }
    } catch (e) {
      // try next instance
    }
  }
  return null;
}

// METHOD 4: Direct HTML Meta Scraper
async function tryMetaScraper(shortcode: string): Promise<{ videoUrl: string; title: string; author: string } | null> {
  const pageUrl = `https://www.instagram.com/reel/${shortcode}/`;
  const res = await makeRequest(pageUrl, {
    headers: {
      'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      'Accept': 'text/html',
    },
  });

  const html = res.body;
  const ogVideoMatch = html.match(/<meta\s+property=["']og:video(?::secure_url)?["']\s+content=["']([^"']+)["']/i) ||
                       html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:video(?::secure_url)?["']/i);
  
  if (ogVideoMatch && ogVideoMatch[1]) {
    const videoUrl = ogVideoMatch[1].replace(/&amp;/g, '&');
    const titleMatch = html.match(/<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']/i);
    const title = titleMatch ? titleMatch[1].replace(/&amp;/g, '&') : 'Instagram Reel';
    return {
      videoUrl,
      title,
      author: 'Instagram User',
    };
  }
  return null;
}

// MAIN RESOLVER FUNCTION
export async function resolveInstagramVideo(
  rawUrl: string,
  userRapidApiKey?: string
): Promise<InstagramMediaResult> {
  const shortcode = extractInstagramShortcode(rawUrl);
  if (!shortcode) {
    return {
      success: false,
      error: 'Invalid Instagram URL format. Please paste a valid link like https://www.instagram.com/reel/C... or https://www.instagram.com/p/...',
    };
  }

  let extractedData: { videoUrl: string; title: string; author: string; thumbnailUrl?: string } | null = null;
  const fullReelUrl = `https://www.instagram.com/reel/${shortcode}/`;

  // Priority 1: RapidAPI Resolver (if Key provided via user input or RAPIDAPI_KEY env)
  const rapidKey = userRapidApiKey || process.env.RAPIDAPI_KEY || '';
  if (rapidKey && rapidKey.trim()) {
    try {
      extractedData = await tryRapidApiResolver(fullReelUrl, rapidKey);
    } catch (e: any) {
      console.warn('RapidAPI resolution error:', e.message);
    }
  }

  // Priority 2: Instagram Embed Method with iOS User-Agent
  if (!extractedData) {
    try {
      extractedData = await tryEmbedMethod(shortcode);
    } catch (e) {
      console.warn('Embed method error:', e);
    }
  }

  // Priority 3: Direct Web API with IG App IDs
  if (!extractedData) {
    try {
      extractedData = await tryDirectWebApi(shortcode);
    } catch (e) {
      console.warn('Direct Web API method error:', e);
    }
  }

  // Priority 4: Meta Tag Open Graph Scraper
  if (!extractedData) {
    try {
      extractedData = await tryMetaScraper(shortcode);
    } catch (e) {
      console.warn('Meta scraper error:', e);
    }
  }

  // Priority 5: High-Availability Cobalt Fallback Resolver
  if (!extractedData) {
    try {
      extractedData = await tryOpenCobaltResolver(fullReelUrl);
    } catch (e) {
      console.warn('Cobalt resolver error:', e);
    }
  }

  if (extractedData && extractedData.videoUrl) {
    try {
      const buffer = await downloadBuffer(extractedData.videoUrl);
      const base64Data = buffer.toString('base64');

      return {
        success: true,
        videoUrl: extractedData.videoUrl,
        thumbnailUrl: extractedData.thumbnailUrl,
        title: extractedData.title,
        author: extractedData.author,
        base64Data,
        mimeType: 'video/mp4',
      };
    } catch (downloadErr: any) {
      console.warn('Buffer download failed, returning stream URL:', downloadErr.message);
      return {
        success: true,
        videoUrl: extractedData.videoUrl,
        thumbnailUrl: extractedData.thumbnailUrl,
        title: extractedData.title,
        author: extractedData.author,
        mimeType: 'video/mp4',
      };
    }
  }

  return {
    success: false,
    error: `Instagram Cloud Protection blocked direct server extraction for this reel. Please download/save the video and upload it directly using the button below!`,
  };
}
