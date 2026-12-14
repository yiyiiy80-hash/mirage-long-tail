// MIRAGE analytics — pure helpers behind the richer report/comparison views.
// No I/O, no DOM: everything here is unit-tested in tests/analytics.test.mjs.
// Inputs are the normalized rows from data.js + results from score.js.

import { FACTORS, num } from './score.js';

export const BANDS = [
  { band: 'SOLID', tone: 'solid', lo: 0, hi: 24 },
  { band: 'MOSTLY REAL', tone: 'real', lo: 25, hi: 44 },
  { band: 'HAZY', tone: 'hazy', lo: 45, hi: 64 },
  { band: 'MIRAGE RISK', tone: 'risk', lo: 65, hi: 84 },
  { band: 'PURE MIRAGE', tone: 'mirage', lo: 85, hi: 100 },
];

export function median(values) {
  const xs = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

// Share of peers scoring strictly below `value` (0–100). Higher = more
// mirage than that share of today's radar.
export function percentileRank(value, values) {
  const xs = values.filter((v) => Number.isFinite(v));
  if (!xs.length || !Number.isFinite(value)) return null;
  return Math.round((xs.filter((v) => v < value).length / xs.length) * 100);
}

// entries: [{ row, result }] → per-band pool counts + 24h volume share.
export function bandDistribution(entries) {
  const totalVol = entries.reduce((s, e) => s + num(e.row.pool.attributes.volume_usd?.h24), 0);
  return BANDS.map((b) => {
    const inBand = entries.filter((e) => e.result.score != null && e.result.score >= b.lo && e.result.score <= b.hi);
    const vol = inBand.reduce((s, e) => s + num(e.row.pool.attributes.volume_usd?.h24), 0);
    return {
      ...b,
      count: inBand.length,
      vol,
      poolShare: entries.length ? (inBand.length / entries.length) * 100 : 0,
      volShare: totalVol ? (vol / totalVol) * 100 : 0,
    };
  });
}

// Points each factor contributes to the final score. Because the score is
// Σ(score×weight)/Σ(weights with data), contributions sum to the score —
// this is the honest "where did my 72 come from?" decomposition.
export function contributions(result) {
  const coverage = result.coverage || 100;
  return FACTORS.map((f) => {
    const fac = result.factors[f.key];
    return {
      key: f.key, label: f.label, weight: f.weight,
      score: fac.score,
      points: fac.score == null ? null : (fac.score * f.weight) / coverage,
    };
  }).sort((a, b) => (b.points ?? -1) - (a.points ?? -1));
}

// Estimated exit quote for selling `sellUsd` worth of token at spot into a
// constant-product pool whose total reserve is `reserveUsd` (half quote
// side). Proceeds = Q·S/(Q+S); impact = S/(Q+S). Same approximation the
// Exit-depth factor uses for its $1,000 reference, generalised.
export function exitQuote(reserveUsd, sellUsd) {
  const q = Math.max(0, num(reserveUsd)) / 2;
  const s = Math.max(0, num(sellUsd));
  if (q <= 0 || s <= 0) return { sellUsd: s, proceeds: 0, haircut: s, impactPct: 100 };
  const proceeds = (q * s) / (q + s);
  return { sellUsd: s, proceeds, haircut: s - proceeds, impactPct: (s / (q + s)) * 100 };
}

// Recent-trades tape statistics: repeat-wallet fingerprints.
export function tapeStats(trades) {
  const list = trades || [];
  const wallets = new Map();
  let buyVol = 0, sellVol = 0, totalVol = 0;
  const sizes = [];
  for (const t of list) {
    const at = t.attributes || {};
    const w = at.tx_from_address || 'unknown';
    const v = num(at.volume_in_usd);
    sizes.push(v); totalVol += v;
    if (at.kind === 'buy') buyVol += v; else sellVol += v;
    const cur = wallets.get(w) || { count: 0, vol: 0 };
    cur.count += 1; cur.vol += v; wallets.set(w, cur);
  }
  const repeats = [...wallets.values()].filter((w) => w.count > 1);
  const repeatVol = repeats.reduce((s, w) => s + w.vol, 0);
  return {
    count: list.length,
    wallets: wallets.size,
    repeatWallets: repeats.length,
    repeatVolShare: totalVol ? (repeatVol / totalVol) * 100 : 0,
    buyVolShare: totalVol ? (buyVol / totalVol) * 100 : 0,
    medianSize: median(sizes),
    largest: sizes.length ? Math.max(...sizes) : null,
    totalVol,
  };
}

// OHLCV summary. The API returns candles newest-first; sort ascending
// before any change/range math (the chart does the same).
export function ohlcvStats(list) {
  const rows = [...(list || [])].sort((a, b) => a[0] - b[0]);
  if (!rows.length) return null;
  const first = rows[0], last = rows[rows.length - 1];
  const high = Math.max(...rows.map((d) => d[2]));
  const low = Math.min(...rows.map((d) => d[3]));
  const totalVol = rows.reduce((s, d) => s + num(d[5]), 0);
  const peak = rows.reduce((m, d) => (num(d[5]) > num(m[5]) ? d : m), rows[0]);
  return {
    hours: rows.length,
    changePct: first[1] > 0 ? ((last[4] - first[1]) / first[1]) * 100 : null,
    high, low,
    rangePct: low > 0 ? ((high - low) / low) * 100 : null,
    totalVol,
    peakHourShare: totalVol ? (num(peak[5]) / totalVol) * 100 : 0,
    peakHourTs: peak[0],
  };
}

// Flat metric set used by the comparison table and peer context.
export function extractMetrics(row, result) {
  const a = row.pool.attributes;
  const f = result.factors;
  return {
    score: result.score,
    band: result.verdict.band,
    vol24: num(a.volume_usd?.h24),
    reserve: num(a.reserve_in_usd),
    fdv: num(a.fdv_usd),
    ratio: f.volLiq.raw.ratio,
    tpt: f.traderLoop.raw.tpt,
    trades: f.traderLoop.raw.trades,
    traders: f.traderLoop.raw.traders,
    top10: f.holders.raw.top10 ?? null,
    impact1k: f.depth.raw.impact1k,
    ageDays: f.age.raw.ageDays,
    coverage: result.coverage,
  };
}
