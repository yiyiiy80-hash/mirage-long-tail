// MIRAGE Score engine — pure functions, no I/O.
// Score 0–100: higher = more mirage (volume/liquidity that likely is not
// what it looks like). Every factor is computed only from CoinGecko Demo
// API onchain fields, and every sub-score is shown to the user with its
// raw inputs so the verdict can be audited. See methodology page / README.

const clamp = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));

// Piecewise-linear interpolation over [x, y] anchor points.
function scale(x, anchors) {
  if (x <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i++) {
    if (x <= anchors[i][0]) {
      const [x0, y0] = anchors[i - 1];
      const [x1, y1] = anchors[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return anchors[anchors.length - 1][1];
}
const logScale = (x, anchors) =>
  scale(Math.log10(Math.max(x, 1e-9)), anchors.map(([a, b]) => [Math.log10(a), b]));

export const FACTORS = [
  { key: 'volLiq', label: 'Volume vs. liquidity', weight: 25 },
  { key: 'traderLoop', label: 'Trader loop', weight: 20 },
  { key: 'holders', label: 'Holder concentration', weight: 15 },
  { key: 'depth', label: 'Exit depth', weight: 15 },
  { key: 'trust', label: 'Trust signals', weight: 15 },
  { key: 'age', label: 'Pool age', weight: 10 },
];

// pool: normalized pool object (see data.js). info: token info or null.
export function mirageScore(pool, info) {
  const a = pool.attributes;
  const vol24 = num(a.volume_usd?.h24);
  const reserve = num(a.reserve_in_usd);
  const tx = a.transactions?.h24 || {};
  const trades = (tx.buys || 0) + (tx.sells || 0);
  const traders = (tx.buyers || 0) + (tx.sellers || 0);
  const ageDays = Math.max(0, (Date.now() - Date.parse(a.pool_created_at)) / 86400e3);

  const factors = {};

  // 1) 24h volume / liquidity reserve. Healthy long-tail pools turn over a
  // fraction of their reserve per day; multiples of it imply churn.
  const ratio = reserve > 0 ? vol24 / reserve : 0;
  factors.volLiq = {
    score: clamp(logScale(ratio, [[0.05, 2], [0.2, 12], [0.5, 26], [1, 42], [2, 58], [4, 74], [8, 86], [20, 100]])),
    raw: { ratio, vol24, reserve },
    explain: `24h volume is ${ratio.toFixed(2)}× the pool's entire liquidity reserve.`,
  };

  // 2) Trades per unique trader. Wash loops inflate trade count without
  // bringing new wallets.
  const tpt = traders > 0 ? trades / traders : 0;
  factors.traderLoop = {
    score: clamp(scale(tpt, [[1, 4], [1.3, 14], [1.8, 34], [2.5, 54], [3.5, 72], [5, 88], [7, 100]])),
    raw: { trades, traders, tpt },
    explain: `${fmtInt(trades)} trades came from only ${fmtInt(traders)} unique traders (${tpt.toFixed(2)} trades each).`,
  };

  // 3) Holder concentration (top 10 wallets) + developer holding.
  const dist = info?.holders?.distribution_percentage;
  const top10 = dist ? num(dist.top_10) : null;
  const devPct = info?.developer_holding_percentage != null
    ? num(info.developer_holding_percentage) : null;
  if (top10 != null) {
    let s = scale(top10, [[8, 4], [15, 16], [25, 36], [35, 54], [50, 76], [65, 92], [80, 100]]);
    if (devPct != null && devPct > 5) s += Math.min(14, (devPct - 5) * 0.7);
    factors.holders = {
      score: clamp(s),
      raw: { top10, devPct, holderCount: info.holders.count },
      explain: `Top 10 wallets hold ${top10.toFixed(1)}% of supply${devPct != null ? `; developer wallet holds ${devPct.toFixed(1)}%` : ''}.`,
    };
  } else {
    factors.holders = { score: null, raw: {}, explain: 'Holder distribution not available for this token yet.' };
  }

  // 4) Exit depth: reserve size + estimated price impact of a $1,000 sell
  // against a constant-product approximation (reserve/2 on the quote side).
  const impact1k = reserve > 0 ? (1000 / (reserve / 2 + 1000)) * 100 : 100;
  factors.depth = {
    score: clamp(logScale(reserve, [[3000, 98], [10000, 88], [30000, 74], [80000, 58], [200000, 42], [500000, 28], [1500000, 14], [5000000, 4]])),
    raw: { reserve, impact1k },
    explain: `Liquidity reserve is ${fmtUsd(reserve)}; selling $1,000 would move the price ≈${impact1k.toFixed(1)}%.`,
  };

  // 5) Trust signals: GT Score inverted + mint/freeze authority + honeypot.
  if (info && typeof info.gt_score === 'number') {
    let s = (100 - info.gt_score) * 0.78;
    const flags = [];
    if (info.mint_authority === 'yes') { s += 12; flags.push('mint authority still active'); }
    if (info.freeze_authority === 'yes') { s += 12; flags.push('freeze authority still active'); }
    if (info.is_honeypot === true) { s += 25; flags.push('flagged as honeypot'); }
    factors.trust = {
      score: clamp(s),
      raw: { gtScore: info.gt_score, flags },
      explain: `GeckoTerminal trust score ${info.gt_score.toFixed(0)}/100${flags.length ? `; ${flags.join('; ')}` : (info.mint_authority === 'no' && info.freeze_authority === 'no' ? '; mint & freeze authority renounced' : '; mint/freeze authority status unknown')}.`,
    };
  } else {
    factors.trust = { score: null, raw: {}, explain: 'Trust metadata not available for this token yet.' };
  }

  // 6) Pool age. Brand-new pools have no track record to trust.
  factors.age = {
    score: clamp(logScale(ageDays + 0.05, [[0.1, 96], [0.5, 86], [1, 76], [3, 62], [7, 50], [14, 40], [30, 28], [90, 15], [365, 5]])),
    raw: { ageDays },
    explain: ageDays < 1
      ? `Pool is ${(ageDays * 24).toFixed(1)} hours old.`
      : `Pool is ${ageDays.toFixed(ageDays < 10 ? 1 : 0)} days old.`,
  };

  // Weighted mean over available factors; missing factors redistribute.
  let wSum = 0, acc = 0;
  for (const f of FACTORS) {
    const s = factors[f.key].score;
    if (s != null) { acc += s * f.weight; wSum += f.weight; }
  }
  const score = wSum ? Math.round(acc / wSum) : null;
  const coverage = wSum; // % of total weight backed by data

  return { score, coverage, factors, verdict: verdictFor(score), insight: insightFor(factors, score) };
}

export function verdictFor(score) {
  if (score == null) return { band: 'UNKNOWN', label: 'Not enough data', tone: 'unknown' };
  if (score < 25) return { band: 'SOLID', label: 'Solid ground', tone: 'solid' };
  if (score < 45) return { band: 'MOSTLY REAL', label: 'Mostly real', tone: 'real' };
  if (score < 65) return { band: 'HAZY', label: 'Hazy — verify before trusting', tone: 'hazy' };
  if (score < 85) return { band: 'MIRAGE RISK', label: 'Mirage risk', tone: 'risk' };
  return { band: 'PURE MIRAGE', label: 'Pure mirage', tone: 'mirage' };
}

// One-sentence editorial insight from the strongest signals.
function insightFor(f, score) {
  if (score == null) return 'Not enough onchain data to judge this pool yet.';
  const r = f.volLiq.raw.ratio;
  const tpt = f.traderLoop.raw.tpt;
  const top10 = f.holders.raw.top10;
  const parts = [];
  if (r >= 4) parts.push(`volume is ${r.toFixed(1)}× the entire liquidity reserve`);
  else if (r >= 1.5) parts.push(`volume turns over the reserve ${r.toFixed(1)}× a day`);
  if (tpt >= 3) parts.push(`${fmtInt(f.traderLoop.raw.traders)} wallets generated ${fmtInt(f.traderLoop.raw.trades)} trades`);
  if (top10 != null && top10 >= 50) parts.push(`top 10 wallets control ${top10.toFixed(0)}% of supply`);
  if (f.depth.raw.impact1k >= 4) parts.push(`a $1,000 sell would move price ≈${f.depth.raw.impact1k.toFixed(1)}%`);
  if (!parts.length) {
    return score < 45
      ? 'Volume, traders and liquidity tell a consistent story.'
      : 'Several signals look stretched; open the report for the full audit.';
  }
  const s = parts.slice(0, 2).join(' and ');
  return s.charAt(0).toUpperCase() + s.slice(1) + ' — classic mirage pattern.';
}

export const num = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) ? n : 0;
};
export const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
export function fmtUsd(n) {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}
export function fmtPrice(n) {
  if (!Number.isFinite(n) || n === 0) return '—';
  if (n >= 1) return `$${n.toFixed(4)}`;
  if (n >= 0.01) return `$${n.toFixed(5)}`;
  return `$${n.toPrecision(4)}`;
}
