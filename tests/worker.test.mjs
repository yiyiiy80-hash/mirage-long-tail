// Worker proxy tests — allowlist, declared fallback, cache, 429 passthrough.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../_worker.js';

let fetchCalls;
let upstreamResponse;
const cacheStore = new Map();

beforeEach(() => {
  fetchCalls = [];
  cacheStore.clear();
  upstreamResponse = () => new Response(JSON.stringify({ data: [] }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
  globalThis.caches = {
    default: {
      match: async (req) => cacheStore.get(req.url)?.clone(),
      put: async (req, res) => { cacheStore.set(req.url, res); },
    },
  };
  globalThis.fetch = async (url, opts) => {
    fetchCalls.push({ url: String(url), headers: opts?.headers || {} });
    return upstreamResponse();
  };
});

const ctx = { waitUntil: (p) => p };
const req = (path) => new Request(`https://mirage.example/api/${path}`);

test('rejects non-allowlisted endpoints without calling upstream', async () => {
  const res = await worker.fetch(req('coins/bitcoin'), {}, ctx);
  assert.equal(res.status, 403);
  assert.equal(fetchCalls.length, 0);
});

test('with a key, calls CoinGecko and declares source=coingecko', async () => {
  const res = await worker.fetch(
    req('onchain/networks/solana/trending_pools?page=1'),
    { COINGECKO_API_KEY: 'test-key-not-real', COINGECKO_PLAN: 'demo' }, ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-mirage-source'), 'coingecko');
  assert.match(fetchCalls[0].url, /^https:\/\/api\.coingecko\.com\/api\/v3\/onchain\//);
  assert.equal(fetchCalls[0].headers['x-cg-demo-api-key'], 'test-key-not-real');
});

test('without a key, falls back to public GeckoTerminal and declares it', async () => {
  const res = await worker.fetch(
    req('onchain/networks/solana/trending_pools?page=1'), {}, ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-mirage-source'), 'geckoterminal-fallback');
  assert.match(fetchCalls[0].url, /^https:\/\/api\.geckoterminal\.com\/api\/v2\/networks\/solana\/trending_pools/);
  assert.equal(fetchCalls[0].headers['x-cg-demo-api-key'], undefined);
});

test('search path maps correctly on the fallback', async () => {
  await worker.fetch(req('onchain/search/pools?query=SOL&network=solana'), {}, ctx);
  assert.match(fetchCalls[0].url, /api\/v2\/search\/pools\?query=SOL/);
});

test('second identical call is served from edge cache', async () => {
  const env = { COINGECKO_API_KEY: 'test-key-not-real' };
  await worker.fetch(req('onchain/networks/solana/new_pools?page=1'), env, ctx);
  const res2 = await worker.fetch(req('onchain/networks/solana/new_pools?page=1'), env, ctx);
  assert.equal(fetchCalls.length, 1);
  assert.equal(res2.headers.get('x-mirage-cache'), 'hit');
});

test('429 passes through with Retry-After and is not cached', async () => {
  upstreamResponse = () => new Response(JSON.stringify({ error: 'rate' }), {
    status: 429, headers: { 'retry-after': '7' },
  });
  const env = { COINGECKO_API_KEY: 'test-key-not-real' };
  const res = await worker.fetch(req('onchain/networks/solana/trending_pools?page=1'), env, ctx);
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('retry-after'), '7');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  await worker.fetch(req('onchain/networks/solana/trending_pools?page=1'), env, ctx);
  assert.equal(fetchCalls.length, 2); // error was not cached
});
