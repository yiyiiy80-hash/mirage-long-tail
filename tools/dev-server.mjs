// Local dev server: serves the static site and emulates the Cloudflare
// Pages Function proxy at /api/*. Reads COINGECKO_API_KEY from the
// environment or a local .env file (never commit .env).
// Usage: node tools/dev-server.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 8788);

let apiKey = process.env.COINGECKO_API_KEY || '';
let plan = process.env.COINGECKO_PLAN || 'demo';
const envPath = join(root, '.env');
if (!apiKey && existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*(COINGECKO_API_KEY|COINGECKO_PLAN)\s*=\s*(.+)\s*$/);
    if (m) { if (m[1] === 'COINGECKO_API_KEY') apiKey = m[2]; else plan = m[2]; }
  }
}

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.md': 'text/markdown' };
const cache = new Map();

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname.startsWith('/api/')) {
    if (!apiKey) {
      res.writeHead(501, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'no_key' }));
    }
    const path = url.pathname.slice(5);
    const key = path + url.search;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 300_000) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(hit.body);
    }
    try {
      const upstream = await fetch(`https://api.coingecko.com/api/v3/${path}${url.search}`, {
        headers: { accept: 'application/json', [plan === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: apiKey },
      });
      const body = await upstream.text();
      if (upstream.ok) cache.set(key, { at: Date.now(), body });
      res.writeHead(upstream.status, { 'content-type': 'application/json' });
      return res.end(body);
    } catch (e) {
      res.writeHead(502, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: 'upstream', detail: String(e) }));
    }
  }
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  const safe = normalize(join(root, file));
  if (!safe.startsWith(root)) { res.writeHead(403); return res.end(); }
  try {
    const body = await readFile(safe);
    res.writeHead(200, { 'content-type': MIME[extname(safe)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  }
}).listen(port, () => {
  console.log(`MIRAGE dev server http://localhost:${port}  (API key: ${apiKey ? 'connected, plan=' + plan : 'none — SAMPLE mode'})`);
});
