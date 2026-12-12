# MIRAGE — Superteam Earn submission pack

Track: **Analytics, Data & Media** (CoinGecko Long Tail hackathon)
Deadline: **15 Dec 2026, ~17:59 El Salvador time (23:59 UTC)** — submit hours early.

## Title
MIRAGE — Is that volume real?

## Live demo
https://mirage-long-tail.pages.dev

## Tagline
A liquidity audit for Solana's long tail: a transparent Mirage Score that checks whether a token's volume agrees with its liquidity, traders and holders.

## Short description (form)
Beyond Solana's top 100, trackers rank tokens by volume and never ask where it came from. MIRAGE audits every long-tail pool with a public, auditable Mirage Score (0–100) built from CoinGecko onchain data — volume vs. liquidity, trades vs. unique traders, holder concentration, exit depth, trust signals and pool age — and turns each token into a shareable report card with a plain-language verdict. Includes a narrative-heat radar, audit-any-token search, 48h OHLCV, holder distribution and a repeat-wallet trades tape.

## Long description (form / README summary)
Solana's long tail is ranked everywhere by 24h volume, but volume is the easiest number to fake: churn a thin pool, loop a handful of wallets, and a dead token looks alive. MIRAGE makes the long tail legible by cross-examining the witnesses: does the volume agree with the liquidity reserve? Do the trades agree with the unique traders? Do the holders agree with the story?

The Radar merges trending + new Solana pools, filters to the long tail (FDV < $100M), and scores each pool. Narrative heat shows which sector — memecoins, AI agents, RWA, DeFi yield, gaming, prediction — is manufacturing the most mirage today. Each token gets a shareable report: gauge, verdict, factor-by-factor audit with raw inputs, OHLCV chart, holder donut, authority badges, and a trades tape that marks repeat wallets. The methodology page publishes the exact formula, weights, endpoints and limitations — audit the auditor.

## How CoinGecko API is used
Onchain endpoints on the Demo plan, well beyond prices: trending_pools + new_pools (radar universe), tokens/{address}/info (holder distribution, GT Score, mint/freeze authority, categories), tokens/{address}/pools (report resolution), pools/{pool}/ohlcv/hour (48h chart), pools/{pool}/trades (repeat-wallet tape), search/pools (audit any token). A Cloudflare Pages Function proxy holds the key server-side, allowlists these endpoints, and caches 5 minutes at the edge to respect Demo limits. “Data by CoinGecko API” attribution appears wherever data is shown. With no key connected, the site runs on clearly-labelled sample tokens in the exact API shape and switches to live data automatically once a key is set.

## How Solana is used
Built specifically for Solana's long tail: pump.fun-style launches and Raydium/Orca/Meteora pools, Solana mint/freeze authority semantics, and Solana holder-distribution buckets. It targets Solana's signature long-tail failure mode — manufactured volume on thin, young pools — and audits any Solana token by contract address.

## What was built new during the hackathon window
Everything: concept and editorial thesis, Mirage Score design, data layer, serverless proxy, UI/design system, hand-rolled SVG charts, methodology, sample fixtures, screenshots and demo video. No pre-existing product was recycled. Reused: public fonts only. AI tools assisted with building, as allowed.

## Submission checklist
- [x] Live demo URL: https://mirage-long-tail.pages.dev (Cloudflare Pages, API key connected server-side, LIVE DATA verified 2026-12-11: 24 pools scanned, median score 55)
- [ ] Public GitHub repo (this folder; README + .env.example, no real keys)
- [ ] Demo video ≤ 3 min (`video/mirage-demo.mp4`) — retake narration/screenshots on live data if possible
- [ ] 2–4 screenshots (`screenshots/`) — retake on live data with `tools/shoot.sh` after key is connected
- [ ] Form sections pasted from this file
- [ ] Optional build-in-public post tagging @coingecko_api and @superteam

## Assets in this folder
- `screenshots/01-radar.png`, `02-token-report.png`, `03-methodology.png`, `04-radar-mobile.png` (sample mode, labelled)
- `video/mirage-demo.mp4` (≤3 min, English narration + captions)
