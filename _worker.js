// Cloudflare Pages advanced-mode worker (_worker.js): same-origin proxy
// for the CoinGecko API + static asset serving.
// The API key lives only in the Pages environment variable
// COINGECKO_API_KEY — never in the browser, never in the repo.
// Responses are cached at the edge for 5 minutes to respect Demo limits
// (100 calls/min, 10,000 credits/month; data freshness starts at 60s).
//
// _worker.js is used instead of functions/ because Direct Upload from
// the Cloudflare dashboard does not compile Pages Functions, but it
// does support advanced-mode _worker.js.
//
// Allowlist: only the onchain endpoints MIRAGE actually uses.

const ALLOWED = [
  /^onchain\/networks\/solana\/(trending_pools|new_pools|pools)$/,
  /^onchain\/networks\/solana\/tokens\/[A-Za-z0-9]+\/(info|pools)$/,
  /^onchain\/networks\/solana\/pools\/[A-Za-z0-9]+(\/ohlcv\/(minute|hour|day)|\/trades|\/info)?$/,
  /^onchain\/search\/pools$/,
];

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }
    if (request.method !== 'GET') {
      return json({ error: 'method_not_allowed' }, 405);
    }

    const path = url.pathname.slice('/api/'.length);
    if (!ALLOWED.some((re) => re.test(path))) {
      return json({ error: 'endpoint_not_allowed' }, 403);
    }
    if (!env.COINGECKO_API_KEY) {
      // Frontend treats 501 as "switch to labelled SAMPLE mode".
      return json({ error: 'no_key' }, 501);
    }

    const upstream = `https://api.coingecko.com/api/v3/${path}${url.search}`;
    const cache = caches.default;
    const cacheKey = new Request(`https://mirage-cache.internal/${path}${url.search}`);
    const hit = await cache.match(cacheKey);
    if (hit) return hit;

    const isPro = env.COINGECKO_PLAN === 'pro';
    const res = await fetch(upstream, {
      headers: {
        accept: 'application/json',
        [isPro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: env.COINGECKO_API_KEY,
      },
    });
    const body = await res.text();
    const out = new Response(body, {
      status: res.status,
      headers: {
        'content-type': 'application/json',
        'cache-control': res.ok ? 'public, max-age=300' : 'no-store',
        'x-mirage-source': 'coingecko',
      },
    });
    if (res.ok) ctx.waitUntil(cache.put(cacheKey, out.clone()));
    return out;
  },
};

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
