# MIRAGE — Is that volume real?

**A liquidity audit for Solana's long tail.** Beyond the top 100, every tracker ranks tokens by 24h volume — and volume is the easiest number in crypto to fake. Churn a thin pool, loop a handful of wallets, and a dead token looks alive.

MIRAGE asks a different question: **does the volume agree with the liquidity, the traders, and the holders?** When those witnesses disagree, you're probably looking at a mirage.

Built for the CoinGecko **Long Tail** hackathon on Superteam Earn (Analytics, Data & Media track). Data by CoinGecko API.

**Live demo:** https://mirage-long-tail.pages.dev

---

## What it does

- **Radar** — merges CoinGecko's trending + new Solana pools, filters to the long tail (FDV < $100M, non-stable base), and audits each pool with a **Mirage Score (0–100)**: 0 = solid ground, 100 = pure mirage. Includes a *narrative heat* view: which story (memecoins, AI agents, RWA, DeFi yield, gaming, prediction) is manufacturing the most mirage today.
- **Token report** — a shareable audit card per token: score gauge, verdict in plain language, and a factor-by-factor breakdown where **every sub-score shows its raw inputs**. Plus 48h OHLCV, holder distribution, authority flags, and a recent-trades tape with repeat wallets marked — loops leave fingerprints.
- **Audit any token** — onchain search by name, symbol, or contract address.
- **Methodology page** — the exact formula, weights, endpoints, and honest limitations. Audit the auditor.

## The Mirage Score

Six factors, each 0–100, combined as a weighted mean. Missing data is excluded and weights renormalize — the report shows score coverage. Nothing is imputed.

| Factor | Weight | Signal |
|---|---|---|
| Volume vs. liquidity | 25% | 24h volume ÷ liquidity reserve (log-scaled) |
| Trader loop | 20% | Trades per unique trader in 24h |
| Holder concentration | 15% | Top-10 wallet share + developer holding |
| Exit depth | 15% | Reserve size + estimated impact of a $1,000 sell |
| Trust signals | 15% | GT Score inverted + mint/freeze authority + honeypot flag |
| Pool age | 10% | Younger pools have no track record |

Verdict bands: **SOLID** 0–24 · **MOSTLY REAL** 25–44 · **HAZY** 45–64 · **MIRAGE RISK** 65–84 · **PURE MIRAGE** 85–100.

## How CoinGecko API is used

All data comes from CoinGecko's onchain (GeckoTerminal) endpoints on the free Demo plan — deliberately beyond price feeds:

| Endpoint | Used for |
|---|---|
| `/onchain/networks/solana/trending_pools` | Radar universe |
| `/onchain/networks/solana/new_pools` | Fresh pools entering the long tail |
| `/onchain/networks/solana/tokens/{address}/info` | Holder distribution, GT Score, mint/freeze authority, categories |
| `/onchain/networks/solana/tokens/{address}/pools` | Report pool resolution |
| `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | 48h price/volume chart |
| `/onchain/networks/solana/pools/{pool}/trades` | Trades tape, repeat-wallet detection |
| `/onchain/search/pools` | Audit-any-token search |

Calls go through a same-origin **Cloudflare Pages Function proxy** (`functions/api/[[path]].js`) that holds the API key server-side, allowlists only the endpoints above, and caches responses at the edge for 5 minutes — respecting Demo limits (100 calls/min, 10,000 credits/month). The key never reaches the browser or this repo. Attribution **“Data by CoinGecko API”** is shown wherever data appears.

**Sample mode:** with no key connected, the site runs on invented tokens in the exact API response shape, clearly labelled SAMPLE in the UI. Connect a key and it switches to live Solana data automatically. Sample data is never presented as real.

## How Solana is used

MIRAGE is built specifically for Solana's long tail: pump.fun-style launches, Raydium/Orca/Meteora pools, mint/freeze authority semantics, and holder distribution buckets (`top_10 / 11_20 / 21_40 / rest`) as returned for Solana. The audit targets the failure mode Solana's long tail is famous for — manufactured volume on thin, young pools.

## Run it locally

```bash
# 1. (Optional, for live data) get a free Demo key:
#    https://www.coingecko.com/en/api/pricing
cp .env.example .env   # paste COINGECKO_API_KEY=...
# 2. Start the dev server (static site + /api proxy emulator)
node tools/dev-server.mjs
# 3. Open http://localhost:8788
```

No build step, no dependencies. Without a key you get labelled sample mode; with a key you get live data.

## Deploy (Cloudflare Pages)

1. Create a Pages project from this repo (no build command; output directory = repo root).
2. Set environment variables: `COINGECKO_API_KEY` (your Demo or Analyst key) and `COINGECKO_PLAN` (`demo` or `pro`).
3. Deploy. The `/api` proxy and edge caching work automatically via Pages Functions.

## Project structure

```
index.html                  App shell
assets/css/style.css        Editorial dark-terminal design system
assets/js/app.js            Router + Radar / Report / Methodology views
assets/js/score.js          Mirage Score engine (pure, documented)
assets/js/data.js           Live/sample data layer, normalization
assets/js/charts.js         Hand-rolled SVG gauge, OHLCV, donut
assets/js/fixtures.js       Generated SAMPLE data (exact API shape)
functions/api/[[path]].js   Cloudflare Pages proxy (key + cache + allowlist)
tools/dev-server.mjs        Local dev server
tools/gen-fixtures.mjs      Deterministic sample-data generator
tools/shoot.sh              Submission screenshot capture
screenshots/  video/        Submission assets
```

## What was built during the hackathon window

Everything: concept, score design, data layer, proxy, UI, charts, methodology, sample fixtures, screenshots and demo video were created new for Long Tail (Dec 1–15 window). No pre-existing product was recycled; the only reused pieces are public fonts (Fraunces, Inter, IBM Plex Mono) and platform APIs. AI tools assisted with building, as the hackathon allows.

## Limitations, honestly

- The score is a **heuristic audit, not proof** of wash trading and not financial advice. Legitimate market making can look loopy.
- It audits one main pool per token; liquidity split across pools can distort ratios.
- Holder data is beta in the API and includes CEX/treasury wallets.
- Unique traders ≠ unique humans; sybil wallets make the trader-loop factor a floor, not a ceiling.

---

*Data by CoinGecko API · Built on Solana · MIRAGE — Is that volume real?*
