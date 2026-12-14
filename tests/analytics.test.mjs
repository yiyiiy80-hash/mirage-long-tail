// MIRAGE unit tests — score engine + analytics helpers. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mirageScore, verdictFor } from '../assets/js/score.js';
import {
  median, percentileRank, bandDistribution, contributions,
  exitQuote, tapeStats, ohlcvStats, extractMetrics,
} from '../assets/js/analytics.js';

const pool = (over = {}) => ({
  attributes: {
    address: 'Pool1111111111111111111111111111111111111',
    volume_usd: { h24: '500000' },
    reserve_in_usd: '100000',
    fdv_usd: '2000000',
    base_token_price_usd: '0.001',
    pool_created_at: new Date(Date.now() - 30 * 86400e3).toISOString(),
    transactions: { h24: { buys: 600, sells: 400, buyers: 300, sellers: 200 } },
    ...over,
  },
});
const info = {
  gt_score: 40, mint_authority: 'no', freeze_authority: 'no',
  developer_holding_percentage: 2,
  holders: { count: 5000, distribution_percentage: { top_10: '30', '11_20': '10', '21_40': '10', rest: '50' } },
};

test('score is bounded 0–100 and verdict bands match thresholds', () => {
  const r = mirageScore(pool(), info);
  assert.ok(r.score >= 0 && r.score <= 100);
  assert.equal(verdictFor(10).band, 'SOLID');
  assert.equal(verdictFor(30).band, 'MOSTLY REAL');
  assert.equal(verdictFor(55).band, 'HAZY');
  assert.equal(verdictFor(70).band, 'MIRAGE RISK');
  assert.equal(verdictFor(90).band, 'PURE MIRAGE');
  assert.equal(verdictFor(null).band, 'UNKNOWN');
});

test('churned thin pool scores far worse than a deep quiet pool', () => {
  const mirage = mirageScore(pool({
    volume_usd: { h24: '2000000' }, reserve_in_usd: '20000',
    transactions: { h24: { buys: 5000, sells: 5000, buyers: 200, sellers: 200 } },
    pool_created_at: new Date(Date.now() - 3600e3).toISOString(),
  }), { ...info, gt_score: 10, mint_authority: 'yes',
        holders: { count: 90, distribution_percentage: { top_10: '70', rest: '10' } } });
  const solid = mirageScore(pool({
    volume_usd: { h24: '50000' }, reserve_in_usd: '2000000',
    transactions: { h24: { buys: 300, sells: 280, buyers: 260, sellers: 240 } },
    pool_created_at: new Date(Date.now() - 400 * 86400e3).toISOString(),
  }), { ...info, gt_score: 95,
        holders: { count: 80000, distribution_percentage: { top_10: '8', rest: '80' } } });
  assert.ok(mirage.score >= 80, `mirage pool scored ${mirage.score}`);
  assert.ok(solid.score <= 25, `solid pool scored ${solid.score}`);
});

test('missing holder/trust data reduces coverage, never imputes', () => {
  const r = mirageScore(pool(), null);
  assert.equal(r.coverage, 70); // 100 − holders 15 − trust 15
  assert.equal(r.factors.holders.score, null);
  assert.equal(r.factors.trust.score, null);
});

test('contributions sum back to the score', () => {
  for (const inf of [info, null]) {
    const r = mirageScore(pool(), inf);
    const sum = contributions(r).reduce((s, c) => s + (c.points ?? 0), 0);
    assert.ok(Math.abs(sum - r.score) <= 1, `sum ${sum} vs score ${r.score}`);
  }
});

test('exitQuote matches constant-product math and the $1k factor', () => {
  const q = exitQuote(100000, 1000); // quote side $50k
  assert.ok(Math.abs(q.impactPct - (1000 / 51000) * 100) < 1e-9);
  assert.ok(Math.abs(q.proceeds + q.haircut - 1000) < 1e-9);
  const r = mirageScore(pool(), info);
  assert.ok(Math.abs(r.factors.depth.raw.impact1k - q.impactPct) < 1e-9);
  assert.equal(exitQuote(0, 1000).impactPct, 100);
  assert.ok(exitQuote(10000, 10000).impactPct > exitQuote(1000000, 10000).impactPct);
});

test('median and percentileRank handle edges', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), null);
  assert.equal(percentileRank(80, [10, 20, 90]), 67);
  assert.equal(percentileRank(5, []), null);
});

test('bandDistribution counts pools and volume shares', () => {
  const mk = (score, vol) => ({
    row: { pool: { attributes: { volume_usd: { h24: String(vol) } } } },
    result: { score },
  });
  const dist = bandDistribution([mk(10, 100), mk(50, 300), mk(90, 600), mk(null, 0)]);
  assert.equal(dist.find((d) => d.band === 'SOLID').count, 1);
  assert.equal(dist.find((d) => d.band === 'PURE MIRAGE').volShare, 60);
  assert.equal(dist.reduce((s, d) => s + d.count, 0), 3);
});

test('tapeStats finds repeat wallets and buy share', () => {
  const t = (w, kind, v) => ({ attributes: { tx_from_address: w, kind, volume_in_usd: String(v) } });
  const s = tapeStats([t('A', 'buy', 100), t('A', 'sell', 100), t('B', 'buy', 200), t('C', 'sell', 600)]);
  assert.equal(s.wallets, 3);
  assert.equal(s.repeatWallets, 1);
  assert.equal(s.repeatVolShare, 20);
  assert.equal(s.buyVolShare, 30);
  assert.equal(s.medianSize, 150);
});

test('ohlcvStats sorts newest-first API candles before math', () => {
  const rows = [ // newest first, as the API returns
    [3000, 2, 2.2, 1.8, 2.1, 50],
    [2000, 1.5, 2.0, 1.4, 2.0, 30],
    [1000, 1.0, 1.6, 0.9, 1.5, 20],
  ];
  const s = ohlcvStats(rows);
  assert.equal(s.hours, 3);
  assert.ok(Math.abs(s.changePct - 110) < 1e-9); // 1.0 → 2.1
  assert.equal(s.peakHourShare, 50);
  assert.equal(ohlcvStats([]), null);
});

test('extractMetrics exposes the comparison fields', () => {
  const row = { pool: pool() };
  const m = extractMetrics(row, mirageScore(pool(), info));
  assert.equal(m.ratio, 5);
  assert.equal(m.tpt, 2);
  assert.equal(m.top10, 30);
  assert.equal(m.coverage, 100);
});
