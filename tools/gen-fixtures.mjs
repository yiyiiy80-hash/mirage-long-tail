// Deterministic SAMPLE fixture generator for MIRAGE.
// Produces data in the EXACT JSON shape of the CoinGecko Demo API onchain
// endpoints, so the data layer normalizes fixtures and live responses
// identically. These tokens are invented; the UI labels this mode SAMPLE.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

// Seeded RNG (mulberry32) so fixtures are stable across runs.
let seed = 20261211;
const rnd = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a, b) => a + rnd() * (b - a);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const fakeAddr = (suffix = '') => {
  let s = '';
  const n = 44 - suffix.length;
  for (let i = 0; i < n; i++) s += B58[Math.floor(rnd() * B58.length)];
  return s + suffix;
};

// name, symbol, narrative, profile: [ageDays, reserveUsd, vol24Usd,
//   buys, sells, buyers, sellers, gtScore, holders, top10%, dev%, mint, freeze]
const TOKENS = [
  ['Mirage Cat', 'MCAT', 'Memecoins', [2, 18400, 412000, 5210, 4980, 612, 588, 38, 1840, 61.2, 18.4, 'yes', 'no']],
  ['Turbo Hamster', 'THAM', 'Memecoins', [5, 96200, 388000, 3310, 3020, 1490, 1310, 55, 6420, 38.5, 6.1, 'no', 'no']],
  ['Sad Frog Index', 'SFROG', 'Memecoins', [46, 412000, 296000, 1980, 1740, 1120, 980, 71, 15800, 24.8, 2.2, 'no', 'no']],
  ['Agent Oracle', 'AORC', 'AI Agents', [12, 268000, 521000, 4020, 3610, 1180, 1040, 62, 8930, 33.9, 9.8, 'no', 'no']],
  ['Neural Nomad', 'NNOM', 'AI Agents', [3, 31700, 274000, 4610, 4305, 402, 371, 31, 1210, 68.4, 24.6, 'yes', 'yes']],
  ['Swarm Mind', 'SWARM', 'AI Agents', [88, 1240000, 486000, 2210, 1930, 1410, 1205, 84, 24100, 17.6, 1.1, 'no', 'no']],
  ['Solar Yield', 'SOLY', 'DeFi Yield', [210, 2860000, 612000, 1640, 1420, 1090, 940, 91, 31200, 12.4, 0.4, 'no', 'no']],
  ['Vault Runner', 'V RUN'.replace(' ', ''), 'DeFi Yield', [27, 188000, 402000, 2860, 2540, 760, 690, 58, 5210, 41.7, 7.9, 'no', 'no']],
  ['Moon APY', 'MAPY', 'DeFi Yield', [1, 9200, 188000, 3120, 2980, 288, 264, 22, 640, 74.9, 31.2, 'yes', 'yes']],
  ['Desert Real Estate', 'DRE', 'RWA', [140, 940000, 96000, 420, 360, 330, 285, 79, 6840, 21.3, 3.0, 'no', 'no']],
  ['Carbon Acre', 'CACRE', 'RWA', [64, 356000, 142000, 690, 610, 402, 355, 74, 4120, 26.1, 4.4, 'no', 'no']],
  ['Pixel Kart', 'PKART', 'Gaming', [19, 142000, 238000, 2130, 1890, 690, 612, 60, 7380, 36.8, 8.7, 'no', 'no']],
  ['Loot Goblin', 'GOB', 'Gaming', [4, 26400, 201000, 3890, 3610, 441, 402, 34, 1580, 63.5, 21.9, 'yes', 'no']],
  ['Arena Token', 'ARENA', 'Gaming', [320, 1980000, 388000, 1320, 1180, 905, 812, 88, 27600, 14.9, 0.8, 'no', 'no']],
  ['Odds Prophet', 'ODDS', 'Prediction', [9, 78400, 264000, 2640, 2310, 588, 521, 49, 2960, 47.2, 12.6, 'no', 'no']],
  ['Crystal Ball', 'CBALL', 'Prediction', [2, 12800, 154000, 2760, 2610, 301, 284, 27, 820, 71.8, 27.3, 'yes', 'yes']],
  ['Dune Walker', 'DUNE', 'Memecoins', [58, 512000, 318000, 1760, 1520, 1015, 890, 76, 12400, 22.6, 1.9, 'no', 'no']],
  ['Ghost Volume', 'GHOST', 'Memecoins', [6, 22100, 356000, 6120, 5890, 512, 489, 29, 1390, 66.1, 19.7, 'yes', 'no']],
  ['Cactus Finance', 'CACT', 'DeFi Yield', [96, 684000, 204000, 880, 760, 612, 530, 82, 9120, 19.8, 1.4, 'no', 'no']],
  ['Synth Shepherd', 'SHEPH', 'AI Agents', [15, 116000, 298000, 2410, 2180, 664, 601, 57, 4480, 39.4, 10.3, 'no', 'no']],
  ['Oasis Index', 'OASIS', 'RWA', [175, 1120000, 88000, 310, 270, 244, 212, 86, 5980, 16.2, 0.9, 'no', 'no']],
  ['Rug Radar', 'RUGR', 'Gaming', [7, 44800, 176000, 1980, 1740, 502, 461, 44, 2210, 52.3, 14.8, 'no', 'yes']],
  ['Heat Haze', 'HAZE', 'Memecoins', [1, 7400, 121000, 2480, 2360, 214, 198, 18, 430, 79.6, 36.5, 'yes', 'yes']],
  ['Solid Ground', 'SOLID', 'DeFi Yield', [260, 3420000, 540000, 1480, 1290, 1020, 905, 93, 38900, 10.8, 0.2, 'no', 'no']],
];

const DEXES = [['raydium', 'Raydium'], ['orca', 'Orca'], ['meteora', 'Meteora'], ['pump_fun', 'Pump.fun']];
const SOL = 'So11111111111111111111111111111111111111112';
const now = Date.now();

const pools = [];
const included = [];
const tokenInfo = {};
const ohlcv = {};
const trades = {};
const seenDex = new Set();

for (const [name, symbol, narrative, p] of TOKENS) {
  const [ageDays, reserve, vol24, buys, sells, buyers, sellers, gt, holders, top10, dev, mint, freeze] = p;
  const addr = fakeAddr(symbol.length <= 5 && rnd() > 0.5 ? 'pump' : '');
  const poolAddr = fakeAddr();
  const [dexId, dexName] = pick(DEXES);
  const supply = between(8e8, 1e10);
  const fdv = Math.min(9.5e7, reserve * between(4, 42));
  const price = fdv / supply;
  const created = new Date(now - ageDays * 86400e3 - between(0, 3600e3)).toISOString();
  const chg = () => (between(-38, 64)).toFixed(3);
  const win = (f) => ({
    buys: Math.max(1, Math.round(buys * f * between(0.85, 1.15))),
    sells: Math.max(1, Math.round(sells * f * between(0.85, 1.15))),
    buyers: Math.max(1, Math.round(buyers * f * between(0.85, 1.15))),
    sellers: Math.max(1, Math.round(sellers * f * between(0.85, 1.15))),
  });
  const pool = {
    id: `solana_${poolAddr}`,
    type: 'pool',
    attributes: {
      base_token_price_usd: String(price),
      base_token_price_native_currency: String(price / 212),
      quote_token_price_usd: '212.4',
      quote_token_price_native_currency: '1.0',
      base_token_price_quote_token: String(price / 212),
      quote_token_price_base_token: String(212 / price),
      address: poolAddr,
      name: `${symbol} / SOL`,
      pool_created_at: created,
      fdv_usd: fdv.toFixed(2),
      market_cap_usd: (fdv * between(0.55, 0.98)).toFixed(2),
      price_change_percentage: { m5: chg(), m15: chg(), m30: chg(), h1: chg(), h6: chg(), h24: chg() },
      transactions: { m5: win(0.006), m15: win(0.018), m30: win(0.036), h1: win(0.07), h6: win(0.34), h24: { buys, sells, buyers, sellers } },
      volume_usd: {
        m5: (vol24 * 0.006).toFixed(2), m15: (vol24 * 0.018).toFixed(2),
        m30: (vol24 * 0.036).toFixed(2), h1: (vol24 * 0.07).toFixed(2),
        h6: (vol24 * 0.34).toFixed(2), h24: vol24.toFixed(2),
      },
      reserve_in_usd: reserve.toFixed(2),
    },
    relationships: {
      base_token: { data: { id: `solana_${addr}`, type: 'token' } },
      quote_token: { data: { id: `solana_${SOL}`, type: 'token' } },
      dex: { data: { id: dexId, type: 'dex' } },
    },
  };
  pools.push(pool);
  included.push({
    id: `solana_${addr}`, type: 'token',
    attributes: { address: addr, name, symbol, decimals: 6, image_url: null, coingecko_coin_id: null },
  });
  if (!seenDex.has(dexId)) {
    seenDex.add(dexId);
    included.push({ id: dexId, type: 'dex', attributes: { name: dexName } });
  }

  const rest = Math.max(1, 100 - top10 - between(6, 14) - between(3, 8));
  const mid1 = (100 - top10 - rest) * 0.62;
  const mid2 = 100 - top10 - rest - mid1;
  tokenInfo[addr] = {
    data: {
      id: `solana_${addr}`, type: 'token',
      attributes: {
        address: addr, name, symbol, decimals: 6, image_url: null,
        coingecko_coin_id: null, websites: [], discord_url: null,
        telegram_handle: null, twitter_handle: null,
        description: `${name} — sample long-tail token used only in MIRAGE sample mode.`,
        gt_score: gt + between(-2, 2),
        gt_score_details: {
          pool: Math.min(100, gt + between(-6, 10)),
          transaction: Math.min(100, gt + between(-14, 6)),
          creation: ageDays > 90 ? 100 : Math.round(30 + ageDays * 2),
          info: Math.round(between(40, 100)),
          holders: Math.max(5, 100 - top10),
        },
        gt_verified: gt > 80,
        categories: [narrative],
        gt_category_ids: [narrative.toLowerCase().replace(/\s+/g, '-')],
        holders: {
          count: holders,
          distribution_percentage: {
            top_10: top10.toFixed(4), '11_20': mid1.toFixed(4),
            '21_40': mid2.toFixed(4), rest: rest.toFixed(4),
          },
          last_updated: new Date(now - 3600e3).toISOString(),
        },
        mint_authority: mint, freeze_authority: freeze,
        is_honeypot: 'unknown', is_nsfw: false,
        developer_address: fakeAddr(),
        developer_holding_percentage: dev.toFixed(2),
      },
    },
  };

  // OHLCV hourly, 48 points, random walk ending near current price.
  const list = [];
  let px = price * between(0.55, 1.5);
  const volPerHour = vol24 / 24;
  for (let i = 47; i >= 0; i--) {
    const drift = (price - px) / (i + 2);
    const open = px;
    const close = Math.max(px * 0.4, px + drift + px * between(-0.09, 0.09));
    const high = Math.max(open, close) * between(1.0, 1.07);
    const low = Math.min(open, close) * between(0.93, 1.0);
    list.push([Math.floor((now - i * 3600e3) / 1000), open, high, low, close, volPerHour * between(0.3, 2.4)]);
    px = close;
  }
  ohlcv[poolAddr] = { data: { id: `solana_${poolAddr}`, type: 'ohlcv', attributes: { ohlcv_list: list } } };

  // Recent trades tape: mirage profiles get repeat wallets + round sizes.
  const tape = [];
  const wallets = Array.from({ length: Math.max(4, Math.round(30 - (buys + sells) / Math.max(1, buyers + sellers) * 4)) }, () => fakeAddr());
  for (let i = 0; i < 30; i++) {
    const kind = rnd() > 0.48 ? 'buy' : 'sell';
    const usd = between(18, Math.max(60, vol24 / Math.max(50, buys + sells) * 6));
    tape.push({
      id: `solana_${fakeAddr().slice(0, 32)}`, type: 'trade',
      attributes: {
        block_timestamp: new Date(now - i * between(20, 240) * 1000).toISOString(),
        tx_hash: fakeAddr() + fakeAddr().slice(0, 20),
        tx_from_address: pick(wallets),
        from_token_amount: (usd / price).toFixed(2),
        to_token_amount: (usd / 212).toFixed(4),
        price_from_in_usd: String(price), price_to_in_usd: '212.4',
        block_number: 380000000 - i * 3,
        kind, volume_in_usd: usd.toFixed(2),
        from_token_address: kind === 'buy' ? SOL : addr,
        to_token_address: kind === 'buy' ? addr : SOL,
      },
    });
  }
  trades[poolAddr] = { data: tape };
}

const out = `// GENERATED by tools/gen-fixtures.mjs — SAMPLE data, invented tokens,
// exact CoinGecko Demo API response shapes. Do not edit by hand.
window.MIRAGE_FIXTURES = ${JSON.stringify({
  generatedAt: new Date(now).toISOString(),
  trendingPools: { data: pools, included },
  tokenInfo, ohlcv, trades,
})};
`;
writeFileSync(join(here, '..', 'assets', 'js', 'fixtures.js'), out);
console.log(`fixtures.js written: ${pools.length} pools`);
