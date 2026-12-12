// MIRAGE data layer.
// Live mode: calls the same-origin /api proxy (Cloudflare Pages Function),
// which holds the CoinGecko API key server-side and caches responses.
// Sample mode: if the proxy reports no key (or is unreachable, e.g. local
// static preview), falls back to clearly-labelled SAMPLE fixtures with the
// exact API response shape. The UI always shows which mode is active.

const NETWORK = 'solana';
let mode = 'unknown'; // 'live' | 'sample'
let fixturesPromise = null;

export const getMode = () => mode;

// Resolve live/sample mode without loading a full view (e.g. a direct
// landing on the methodology page, so the header badge never sticks on '…').
export async function ensureMode() {
  if (mode !== 'unknown') return mode;
  try { await api(`onchain/networks/${NETWORK}/trending_pools?page=1`); }
  catch { mode = 'sample'; }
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

async function api(path) {
  const res = await fetch(`/api/${path}`, { headers: { accept: 'application/json' } });
  if (res.status === 501) throw new Error('no_key');
  if (!res.ok) throw new Error(`api_${res.status}`);
  mode = 'live';
  return res.json();
}

async function withFallback(liveFn, fixtureFn) {
  if (mode !== 'sample') {
    try { return await liveFn(); }
    catch (e) {
      if (e.message !== 'no_key' && mode === 'live') throw e;
      mode = 'sample';
    }
  }
  const fx = await loadFixtures();
  return fixtureFn(fx);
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
      // Token info (holders, GT score, authorities) for the visible set.
      await Promise.all(rows.map(async (r) => {
        try {
          const info = await api(`onchain/networks/${NETWORK}/tokens/${r.tokenAddress}/info`);
          r.info = info.data?.attributes || null;
        } catch { r.info = null; }
        r.narrative = narrativeOf(r.info, r.token);
      }));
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
      if (!row) throw new Error('not_found');
      row.info = infoPayload?.data?.attributes || null;
      row.narrative = narrativeOf(row.info, row.token);
      const poolAddr = row.pool.attributes.address;
      const [ohlcv, trades] = await Promise.all([
        api(`onchain/networks/${NETWORK}/pools/${poolAddr}/ohlcv/hour?aggregate=1&limit=48`).catch(() => null),
        api(`onchain/networks/${NETWORK}/pools/${poolAddr}/trades`).catch(() => null),
      ]);
      return { row, ohlcv: ohlcv?.data?.attributes?.ohlcv_list || [], trades: trades?.data || [] };
    },
    (fx) => {
      const rows = normalizePools(fx.trendingPools);
      const row = rows.find((r) => r.tokenAddress === tokenAddress) ||
        rows.find((r) => r.pool.attributes.address === poolAddress);
      if (!row) throw new Error('not_found');
      row.info = fx.tokenInfo[row.tokenAddress]?.data?.attributes || null;
      row.narrative = narrativeOf(row.info, row.token);
      const poolAddr = row.pool.attributes.address;
      return {
        row,
        ohlcv: fx.ohlcv[poolAddr]?.data?.attributes?.ohlcv_list || [],
        trades: fx.trades[poolAddr]?.data || [],
      };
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
