// MIRAGE data layer.
// Live mode: calls the same-origin /api proxy (Cloudflare Pages worker),
// which holds the CoinGecko API key server-side and caches responses.
// If no key is connected the proxy falls back to the public GeckoTerminal
// API (CoinGecko's onchain product, same response shape) and says so via
// the x-mirage-source header — the UI badge declares which source served.
// Sample mode: only if the proxy is unreachable entirely (e.g. a static
// preview with no /api), falls back to clearly-labelled SAMPLE fixtures
// with the exact API response shape. The UI always shows the active mode.

const NETWORK = 'solana';
let mode = 'unknown'; // 'live' | 'sample'
let source = null; // 'coingecko' | 'geckoterminal-fallback' | 'sample'
let fixturesPromise = null;

export const getMode = () => mode;
export const getSource = () => source;

// Friendly, judge-readable error text. Raw codes stay in e.code for logs.
export class MirageError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const friendly = (status) => status === 429
  ? new MirageError('rate_limited', 'The data provider is rate-limiting us right now (HTTP 429). Wait a few seconds and retry — cached pools usually recover first.')
  : status === 404
    ? new MirageError('not_found', 'That token or pool was not found on Solana.')
    : new MirageError(`api_${status}`, `The data provider returned an error (HTTP ${status}). Please retry in a moment.`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One API call with a hard timeout and bounded retry on 429/5xx.
// Backoff honours Retry-After (capped) and adds jitter so a radar full of
// token-info calls does not retry in lockstep.
async function api(path, { timeoutMs = 12000, retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`/api/${path}`, {
        headers: { accept: 'application/json' }, signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.status === 501) throw new MirageError('no_key', 'No data source connected.');
      // Any response carrying our source header proves the live proxy is
      // up — even a 404 for a bad address. That keeps real errors honest
      // instead of silently swapping in sample tokens. (A static preview
      // has no such header, so it still falls back to labelled SAMPLE.)
      const src = res.headers.get('x-mirage-source');
      if (src) { mode = 'live'; source = src; }
      if (res.ok) return res.json();
      lastErr = friendly(res.status);
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === retries) throw lastErr;
      const retryAfter = Number(res.headers.get('retry-after'));
      const wait = Math.min(
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 700 * 2 ** attempt,
        4000,
      ) + Math.random() * 300;
      await sleep(wait);
    } catch (e) {
      clearTimeout(timer);
      if (e instanceof MirageError) throw e;
      lastErr = e.name === 'AbortError'
        ? new MirageError('timeout', 'The data provider took too long to answer. Check your connection and retry.')
        : new MirageError('offline', 'Could not reach the data proxy. Check your connection and retry.');
      if (attempt === retries) throw lastErr;
      await sleep(600 * 2 ** attempt + Math.random() * 300);
    }
  }
  throw lastErr;
}

// Resolve live/sample mode without loading a full view (e.g. a direct
// landing on the methodology page, so the header badge never sticks on '…').
export async function ensureMode() {
  if (mode !== 'unknown') return mode;
  try { await api(`onchain/networks/${NETWORK}/trending_pools?page=1`); }
  catch { mode = 'sample'; source = 'sample'; }
  return mode;
}

function loadFixtures() {
  if (!fixturesPromise) {
    fixturesPromise = new Promise((resolve, reject) => {
      if (window.MIRAGE_FIXTURES) return resolve(window.MIRAGE_FIXTURES);
      const s = document.createElement('script');
      s.src = 'assets/js/fixtures.js';
      s.onload = () => resolve(window.MIRAGE_FIXTURES);
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  return fixturesPromise;
}

async function withFallback(liveFn, fixtureFn) {
  if (mode !== 'sample') {
    try { return await liveFn(); }
    catch (e) {
      // Once live data has flowed, surface real errors honestly instead of
      // silently swapping in invented tokens. Sample mode is only for
      // "no proxy at all" (static preview / no source connected).
      if (mode === 'live' && e.code !== 'no_key') throw e;
      mode = 'sample'; source = 'sample';
    }
  }
  const fx = await loadFixtures();
  return fixtureFn(fx);
}

// Bounded-concurrency map: the radar needs ~24 token-info calls; firing
// them all at once is how you earn a 429 on the Demo plan.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

const NARRATIVES = [
  [/meme|pump|frog|cat|dog|pepe|wojak/i, 'Memecoins'],
  [/ai|agent|neural|swarm|oracle/i, 'AI Agents'],
  [/rwa|real|estate|carbon|acre|treasury/i, 'RWA'],
  [/yield|vault|apy|defi|lending|stake/i, 'DeFi Yield'],
  [/game|gaming|kart|arena|loot|pixel/i, 'Gaming'],
  [/prediction|odds|bet|prophet/i, 'Prediction'],
];
export function narrativeOf(info, token) {
  const cats = (info?.categories || []).join(' ');
  for (const [re, label] of NARRATIVES) if (re.test(cats)) return label;
  const hay = `${token?.name || ''} ${token?.symbol || ''}`;
  for (const [re, label] of NARRATIVES) if (re.test(hay)) return label;
  return 'Long tail';
}

function normalizePools(payload) {
  const included = new Map((payload.included || []).map((i) => [i.id, i]));
  return (payload.data || []).map((pool) => {
    const baseId = pool.relationships?.base_token?.data?.id;
    const dexId = pool.relationships?.dex?.data?.id;
    const token = included.get(baseId)?.attributes || {};
    return {
      pool,
      token,
      tokenAddress: token.address || (baseId || '').replace(`${NETWORK}_`, ''),
      dexName: included.get(dexId)?.attributes?.name || dexId || 'DEX',
    };
  }).filter((r) => r.tokenAddress && !/^(SOL|WSOL|USDC|USDT)$/i.test(r.token.symbol || ''));
}

// Long-tail heuristic: outside the top-100 universe ≈ FDV under $100M and
// not a stable/wrapped major. Documented on the methodology page.
const isLongTail = (r) => {
  const fdv = parseFloat(r.pool.attributes.fdv_usd || '0');
  return fdv > 0 && fdv < 100_000_000;
};

export async function loadRadar() {
  return withFallback(
    async () => {
      const [trending, fresh] = await Promise.all([
        api(`onchain/networks/${NETWORK}/trending_pools?include=base_token,dex&page=1`),
        api(`onchain/networks/${NETWORK}/new_pools?include=base_token,dex&page=1`),
      ]);
      const seen = new Set();
      const rows = [...normalizePools(trending), ...normalizePools(fresh)]
        .filter((r) => isLongTail(r) && !seen.has(r.pool.attributes.address) && seen.add(r.pool.attributes.address))
        .sort((a, b) => parseFloat(b.pool.attributes.volume_usd?.h24 || 0) - parseFloat(a.pool.attributes.volume_usd?.h24 || 0))
        .slice(0, 24);
      // Token info (holders, GT score, authorities) for the visible set,
      // at most 6 in flight to stay friendly with Demo rate limits.
      await mapLimit(rows, 6, async (r) => {
        try {
          const info = await api(`onchain/networks/${NETWORK}/tokens/${r.tokenAddress}/info`);
          r.info = info.data?.attributes || null;
        } catch { r.info = null; }
        r.narrative = narrativeOf(r.info, r.token);
      });
      return rows;
    },
    (fx) => normalizePools(fx.trendingPools).map((r) => {
      r.info = fx.tokenInfo[r.tokenAddress]?.data?.attributes || null;
      r.narrative = narrativeOf(r.info, r.token);
      return r;
    }),
  );
}

export async function loadReport(tokenAddress, poolAddress) {
  return withFallback(
    async () => {
      const [poolsPayload, infoPayload] = await Promise.all([
        api(`onchain/networks/${NETWORK}/tokens/${tokenAddress}/pools?include=base_token,dex&page=1`),
        api(`onchain/networks/${NETWORK}/tokens/${tokenAddress}/info`).catch(() => null),
      ]);
      const rows = normalizePools(poolsPayload);
      const row = rows.find((r) => r.pool.attributes.address === poolAddress) || rows[0];
      if (!row) throw new MirageError('not_found', 'No Solana pool could be loaded for that address.');
      row.info = infoPayload?.data?.attributes || null;
      row.narrative = narrativeOf(row.info, row.token);
      const poolAddr = row.pool.attributes.address;
      const [ohlcv, trades] = await Promise.all([
        api(`onchain/networks/${NETWORK}/pools/${poolAddr}/ohlcv/hour?aggregate=1&limit=48`).catch(() => null),
        api(`onchain/networks/${NETWORK}/pools/${poolAddr}/trades`).catch(() => null),
      ]);
      // API returns candles newest-first; normalise to ascending once here.
      const candles = [...(ohlcv?.data?.attributes?.ohlcv_list || [])].sort((a, b) => a[0] - b[0]);
      return { row, ohlcv: candles, trades: trades?.data || [] };
    },
    (fx) => {
      const rows = normalizePools(fx.trendingPools);
      const row = rows.find((r) => r.tokenAddress === tokenAddress) ||
        rows.find((r) => r.pool.attributes.address === poolAddress);
      if (!row) throw new MirageError('not_found', 'No sample token matches that address.');
      row.info = fx.tokenInfo[row.tokenAddress]?.data?.attributes || null;
      row.narrative = narrativeOf(row.info, row.token);
      const poolAddr = row.pool.attributes.address;
      const candles = [...(fx.ohlcv[poolAddr]?.data?.attributes?.ohlcv_list || [])].sort((a, b) => a[0] - b[0]);
      return { row, ohlcv: candles, trades: fx.trades[poolAddr]?.data || [] };
    },
  );
}

export async function searchPools(query) {
  return withFallback(
    async () => {
      const payload = await api(`onchain/search/pools?query=${encodeURIComponent(query)}&network=${NETWORK}&include=base_token,dex&page=1`);
      return normalizePools(payload).slice(0, 12);
    },
    (fx) => {
      const q = query.toLowerCase();
      return normalizePools(fx.trendingPools)
        .filter((r) => `${r.token.name} ${r.token.symbol} ${r.tokenAddress}`.toLowerCase().includes(q))
        .slice(0, 12);
    },
  );
}
