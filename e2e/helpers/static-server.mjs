#!/usr/bin/env node
/**
 * Zero-dependency GitHub-Pages-accurate static HTTP server for Datos Bolivia (`datos-bo`) E2E tests.
 *
 * Guarantees:
 * - Binds on OS-assigned ephemeral free port (`port = 0` by default) on `127.0.0.1` -> 0 port collisions.
 * - Supports `/datos-bo`, `/`, and `auto` base-path modes (`/` -> `302 /datos-bo/`, `/datos-bo` -> `302 /datos-bo/`).
 * - Resolves `<subpath>` -> `<dist>/<subpath>` -> `<dist>/<subpath>/index.html` -> `<dist>/<subpath>.html`.
 * - Returns strict `404 text/plain` on missing non-HTML assets (`.js`, `.css`, `.json`, `.ndjson`, `.woff2`, `.webp`, `.svg`, `.xml`, `.txt`, `.csv`, `.wasm`, etc.).
 * - Serves `<dist>/404.html` (`Content-Type: text/html; charset=utf-8`, `X-Static-Fallback: 404.html`) on un-prerendered SPA routes.
 * - Full MIME table + `GET`, `HEAD`, and HTTP `Range` (`206 Partial Content`) support.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.geojson': 'application/json; charset=utf-8',
  '.topojson': 'application/json; charset=utf-8',
  '.jsonld': 'application/ld+json; charset=utf-8',
  '.ndjson': 'application/x-ndjson; charset=utf-8',
  '.jsonl': 'application/x-ndjson; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.wasm': 'application/wasm',
};

const NON_HTML_ASSET_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.css',
  '.json',
  '.ndjson',
  '.jsonl',
  '.jsonld',
  '.geojson',
  '.topojson',
  '.woff2',
  '.woff',
  '.ttf',
  '.otf',
  '.eot',
  '.webp',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.ico',
  '.xml',
  '.txt',
  '.csv',
  '.tsv',
  '.parquet',
  '.wasm',
  '.map',
  '.pdf',
  '.zip',
]);

function parseArgs(argv) {
  const args = {
    distDir: process.env.E2E_DIST_DIR || path.resolve(__dirname, '../../web/dist'),
    host: process.env.E2E_HOST || '127.0.0.1',
    port: process.env.E2E_PORT ? Number(process.env.E2E_PORT) : 0,
    basePath: process.env.E2E_BASE_PATH || 'auto',
    portFile: process.env.E2E_PORT_FILE || '',
    fallbackStatus: process.env.E2E_SPA_FALLBACK_STATUS === '200' ? 200 : 404,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--dist' && next) {
      args.distDir = next;
      i += 1;
    } else if (arg === '--host' && next) {
      args.host = next;
      i += 1;
    } else if (arg === '--port' && next) {
      args.port = Number(next);
      i += 1;
    } else if (arg === '--base-path' && next) {
      args.basePath = next;
      i += 1;
    } else if (arg === '--port-file' && next) {
      args.portFile = next;
      i += 1;
    } else if (arg === '--fallback-status' && next) {
      args.fallbackStatus = Number(next) === 200 ? 200 : 404;
      i += 1;
    }
  }
  return args;
}

function resolveBasePath(rawBasePath, distRoot) {
  if (!rawBasePath || rawBasePath === 'auto') {
    const indexHtmlPath = path.join(distRoot, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      try {
        const html = fs.readFileSync(indexHtmlPath, 'utf8');
        if (/["']\/datos-bo\//.test(html)) {
          return '/datos-bo';
        }
        return '/';
      } catch {
        return '/datos-bo';
      }
    }
    return '/datos-bo';
  }
  if (rawBasePath === '/') return '/';
  const cleaned = `/${rawBasePath.replace(/^\/+|\/+$/g, '')}`;
  return cleaned === '/' ? '/' : cleaned;
}

function isRegularFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function safeJoinInsideDist(distRoot, relativeSubpath) {
  const normalizedSub = relativeSubpath.replace(/^\/+/, '');
  const candidate = path.resolve(distRoot, normalizedSub);
  if (candidate !== distRoot && !candidate.startsWith(distRoot + path.sep)) {
    return null;
  }
  return candidate;
}

function sendPlainText(res, statusCode, message, isHead) {
  const buf = Buffer.from(message, 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': buf.length,
    'Cache-Control': 'no-cache',
  });
  if (isHead) {
    res.end();
  } else {
    res.end(buf);
  }
}

function streamFile(req, res, filePath, statusCode, extraHeaders = {}) {
  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isHead = req.method === 'HEAD';
  const rangeHeader = req.headers.range;

  if (rangeHeader && statusCode === 200 && stat.size > 0) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
    if (match) {
      let start = match[1] ? Number.parseInt(match[1], 10) : 0;
      let end = match[2] ? Number.parseInt(match[2], 10) : stat.size - 1;
      if (match[1] === '' && match[2] !== '') {
        const suffixLen = Number.parseInt(match[2], 10);
        start = Math.max(0, stat.size - suffixLen);
        end = stat.size - 1;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= stat.size) {
        res.writeHead(416, {
          'Content-Range': `bytes */${stat.size}`,
        });
        res.end();
        return;
      }
      end = Math.min(end, stat.size - 1);
      const chunkLength = end - start + 1;
      res.writeHead(206, {
        'Content-Type': contentType,
        'Content-Length': chunkLength,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
        ...extraHeaders,
      });
      if (isHead) {
        res.end();
        return;
      }
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(statusCode, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
    ...extraHeaders,
  });

  if (isHead) {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

export function createStaticServer(rawOptions = {}) {
  const distRoot = path.resolve(rawOptions.distDir || path.resolve(__dirname, '../../web/dist'));
  const basePath = resolveBasePath(rawOptions.basePath || 'auto', distRoot);
  const fallbackStatus = rawOptions.fallbackStatus === 200 ? 200 : 404;

  const server = http.createServer((req, res) => {
    const method = req.method || 'GET';
    if (method === 'OPTIONS') {
      res.writeHead(204, { Allow: 'GET, HEAD, OPTIONS' });
      res.end();
      return;
    }
    const isHead = method === 'HEAD';
    if (method !== 'GET' && !isHead) {
      sendPlainText(res, 405, 'Method Not Allowed\n', false);
      return;
    }

    const rawUrl = req.url || '/';
    const qIndex = rawUrl.indexOf('?');
    const rawPathname = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
    const rawSearch = qIndex >= 0 ? rawUrl.slice(qIndex) : '';

    let decodedPathname;
    try {
      decodedPathname = decodeURIComponent(rawPathname);
    } catch {
      sendPlainText(res, 400, 'Bad Request: Malformed URI\n', isHead);
      return;
    }

    let subpath = '';
    if (basePath !== '/') {
      if (decodedPathname === '/' || decodedPathname === basePath) {
        res.writeHead(302, {
          Location: `${basePath}/${rawSearch}`,
          'Cache-Control': 'no-cache',
        });
        res.end();
        return;
      }
      const prefixWithSlash = `${basePath}/`;
      if (!decodedPathname.startsWith(prefixWithSlash)) {
        sendPlainText(res, 404, `Not Found (outside base path ${basePath}/): ${decodedPathname}\n`, isHead);
        return;
      }
      subpath = decodedPathname.slice(prefixWithSlash.length);
    } else {
      subpath = decodedPathname.replace(/^\/+/, '');
    }

    const trimmedSubpath = subpath.replace(/\/+$/, '');

    // 1. Root index.html
    if (trimmedSubpath === '') {
      const rootIndex = path.join(distRoot, 'index.html');
      if (isRegularFile(rootIndex)) {
        streamFile(req, res, rootIndex, 200);
        return;
      }
      sendPlainText(res, 404, 'Not Found: index.html missing in dist\n', isHead);
      return;
    }

    const directCandidate = safeJoinInsideDist(distRoot, trimmedSubpath);
    if (!directCandidate) {
      sendPlainText(res, 403, 'Forbidden: Path traversal blocked\n', isHead);
      return;
    }

    // 2. Exact file `<dist>/<subpath>`
    if (isRegularFile(directCandidate)) {
      streamFile(req, res, directCandidate, 200);
      return;
    }

    // 3. Directory index `<dist>/<subpath>/index.html`
    const dirIndexCandidate = path.join(directCandidate, 'index.html');
    if (isRegularFile(dirIndexCandidate)) {
      streamFile(req, res, dirIndexCandidate, 200);
      return;
    }

    // 4. Clean `.html` file `<dist>/<subpath>.html`
    const htmlCandidate = `${directCandidate}.html`;
    if (isRegularFile(htmlCandidate)) {
      streamFile(req, res, htmlCandidate, 200);
      return;
    }

    // 5. Missing non-HTML asset -> strict 404 text/plain (never mask missing JS/JSON/WASM/woff2 with HTML!)
    const ext = path.extname(trimmedSubpath).toLowerCase();
    if (NON_HTML_ASSET_EXTENSIONS.has(ext)) {
      sendPlainText(res, 404, `Asset Not Found: ${decodedPathname}\n`, isHead);
      return;
    }

    // 6. GitHub Pages `404.html` SPA router fallback
    const fallback404 = path.join(distRoot, '404.html');
    if (isRegularFile(fallback404)) {
      streamFile(req, res, fallback404, fallbackStatus, {
        'X-Static-Fallback': '404.html',
      });
      return;
    }

    sendPlainText(res, 404, `Route Not Found: ${decodedPathname}\n`, isHead);
  });

  return { server, distRoot, basePath };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const opts = parseArgs(process.argv.slice(2));
  const { server, distRoot, basePath } = createStaticServer(opts);

  server.listen(opts.port, opts.host, () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : opts.port;
    const baseTrailing = basePath === '/' ? '/' : `${basePath}/`;
    const readyUrl = `http://${opts.host}:${actualPort}${baseTrailing}`;

    if (opts.portFile) {
      const tmpPortFile = `${opts.portFile}.tmp.${process.pid}`;
      fs.writeFileSync(tmpPortFile, `${readyUrl}\n`, 'utf8');
      fs.renameSync(tmpPortFile, opts.portFile);
    }

    process.stdout.write(`E2E_STATIC_SERVER_READY=${readyUrl} (dist=${distRoot})\n`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
