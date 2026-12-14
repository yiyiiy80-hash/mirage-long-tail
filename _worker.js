// Cloudflare Pages advanced-mode worker (_worker.js): same-origin proxy
// for the CoinGecko API + static asset serving.
// The API key lives only in the Pages environment variable
// COINGECKO_API_KEY — never in the browser, never in the repo.
// Responses are cached at the edge for 5 minutes to respect Demo limits
// (100 calls/min, 10,000 credits/month; data freshness starts at 60s).
// With no key connected, falls back to the public GeckoTerminal API
// (CoinGecko's onchain product) and declares it via x-mirage-source.
//
// _worker.js is used instead of functions/ because Direct Upload from
// the Cloudflare dashboard does not compile Pages Functions, but it
// does support advanced-mode _worker.js.

// Shared proxy logic (kept identical in _worker.js and functions/api):
// allowlist → edge cache (5 min) → CoinGecko with server-side key, or the
// public GeckoTerminal API as a declared fallback when no key is set.
// Upstream timeout 15s; 429/5xx pass through with Retry-After so the
// client's bounded backoff can honour it. Errors are never cached.

const ALLOWED = [
  /^onchain\/networks\/solana\/(trending_pools|new_pools|pools)$/,
  /^onchain\/networks\/solana\/tokens\/[A-Za-z0-9]+\/(info|pools)$/,
  /^onchain\/networks\/solana\/pools\/[A-Za-z0-9]+(\/ohlcv\/(minute|hour|day)|\/trades|\/info)?$/,
  /^onchain\/search\/pools$/,
];

async function proxyApi(request, env, ctx, path) {
  if (!ALLOWED.some((re) => re.test(path))) {
    return json({ error: 'endpoint_not_allowed' }, 403);
  }
  const url = new URL(request.url);
  const hasKey = Boolean(env.COINGECKO_API_KEY);
  const source = hasKey ? 'coingecko' : 'geckoterminal-fallback';
  // GeckoTerminal public API mirrors the CoinGecko onchain shape:
  // onchain/networks/... → networks/..., onchain/search/... → search/...
  const upstream = hasKey
    ? `https://api.coingecko.com/api/v3/${path}${url.search}`
    : `https://api.geckoterminal.com/api/v2/${path.replace(/^onchain\//, '')}${url.search}`;

  const cache = caches.default;
  const cacheKey = new Request(`https://mirage-cache.internal/${source}/${path}${url.search}`);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const out = new Response(hit.body, hit);
    out.headers.set('x-mirage-cache', 'hit');
    return out;
  }

  const isPro = env.COINGECKO_PLAN === 'pro';
  let res;
  try {
    res = await fetch(upstream, {
      headers: {
        accept: 'application/json',
        ...(hasKey
          ? { [isPro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: env.COINGECKO_API_KEY }
          : {}),
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    return json({ error: 'upstream_timeout' }, 504);
  }
  const body = await res.text();
  const headers = {
    'content-type': 'application/json',
    'cache-control': res.ok ? 'public, max-age=300' : 'no-store',
    'x-mirage-source': source,
    'x-mirage-cache': 'miss',
  };
  const retryAfter = res.headers.get('retry-after');
  if (retryAfter) headers['retry-after'] = retryAfter;
  const out = new Response(body, { status: res.status, headers });
  if (res.ok) ctx.waitUntil(cache.put(cacheKey, out.clone()));
  return out;
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }
    if (request.method !== 'GET') {
      return json({ error: 'method_not_allowed' }, 405);
    }
    return proxyApi(request, env, ctx, url.pathname.slice('/api/'.length));
  },
};
