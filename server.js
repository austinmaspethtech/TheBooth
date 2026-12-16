// Tiny server: serves the page, relays ESPN's live game feed, and (optionally) asks Claude for booth lines.
// Start with:  npm start   then open http://localhost:3000
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listGames, getGame } from './docs/espn.js';
import { claudeAvailable, claudeLines } from './lib/claude.js';

const PORT = Number(process.env.PORT || 3000);
const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'docs');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

// Short cache so several open tabs don't hammer ESPN.
const cache = new Map();
async function cached(key, ms, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ms) return hit.v;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  return v;
}

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 1e6) throw new Error('body too large');
  }
  return JSON.parse(data || '{}');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname === '/api/config') {
      return send(res, 200, { engine: claudeAvailable() ? 'claude' : 'builtin' });
    }
    if (url.pathname === '/api/games') {
      const date = url.searchParams.get('date') || '';
      if (date && !/^\d{8}$/.test(date)) return send(res, 400, { error: 'date must be YYYYMMDD' });
      return send(res, 200, await cached(`games:${date}`, 15000, () => listGames(date)));
    }
    const m = url.pathname.match(/^\/api\/game\/(\d+)$/);
    if (m) return send(res, 200, await cached(`game:${m[1]}`, 5000, () => getGame(m[1])));
    if (url.pathname === '/api/commentary' && req.method === 'POST') {
      if (!claudeAvailable()) return send(res, 501, { error: 'No Claude credentials; using the built-in booth.' });
      const ctx = await readBody(req);
      return send(res, 200, { lines: await claudeLines(ctx) });
    }

    // Static files
    const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
    const file = join(ROOT, path);
    if (!file.startsWith(ROOT)) return send(res, 403, 'forbidden', 'text/plain');
    const body = await readFile(file);
    return send(res, 200, body, TYPES[extname(file)] || 'application/octet-stream');
  } catch (err) {
    if (err.code === 'ENOENT') return send(res, 404, 'not found', 'text/plain');
    console.error(err);
    return send(res, 502, { error: String(err.message || err) });
  }
});

server.listen(PORT, () => {
  console.log(`\n  The booth is open: http://localhost:${PORT}`);
  console.log(`  Commentary engine: ${claudeAvailable() ? 'Claude (' + (process.env.BOOTH_MODEL || 'claude-opus-5-5') + ')' : 'built-in (set ANTHROPIC_API_KEY for Claude-written lines)'}\n`);
});
