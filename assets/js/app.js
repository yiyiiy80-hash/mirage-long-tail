import { loadRadar, loadReport, searchPools, getMode, ensureMode } from './data.js';
import { mirageScore, FACTORS, num, fmtUsd, fmtPrice, fmtInt } from './score.js';
import { gaugeSvg, ohlcvSvg, donutSvg, toneColor, esc } from './charts.js';

const app = document.getElementById('app');
const badge = document.getElementById('mode-badge');

function setBadge() {
  const m = getMode();
  badge.textContent = m === 'live' ? '● LIVE DATA' : m === 'sample' ? '◆ SAMPLE DATA' : '…';
  badge.className = `mode-badge ${m}`;
}
const sampleNote = () => getMode() === 'sample'
  ? `<p class="sample-note"><span>◆</span><span><strong>Sample mode.</strong> No CoinGecko API key is connected yet, so you are seeing invented tokens in the exact API shape. Connect a free Demo key (see README) and this page switches to live Solana data automatically.</span></p>`
  : '';

const scoreOf = (row) => mirageScore(row.pool, row.info);
const tokenLink = (row) => `#/token/${row.tokenAddress}?pool=${row.pool.attributes.address}`;
const ageLabel = (iso) => {
  const d = (Date.now() - Date.parse(iso)) / 86400e3;
  return d < 1 ? `${(d * 24).toFixed(0)}h old` : d < 90 ? `${d.toFixed(0)}d old` : `${(d / 30).toFixed(1)}mo old`;
};

/* ---------------- Radar ---------------- */
let radarRows = null;
let sortMode = 'mirage';

async function viewRadar() {
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === 'radar'));
  app.innerHTML = `<div class="loading"><div class="loading-bar"></div><p>Scanning the long tail…</p></div>`;
  try {
    radarRows = (await loadRadar()).map((row) => ({ row, result: scoreOf(row) }));
  } catch (e) {
    app.innerHTML = `<div class="error-box"><h2>Could not load the radar</h2><p class="muted">${esc(e.message)}</p></div>`;
    return;
  }
  setBadge();
  renderRadar();
}

function renderRadar() {
  const rows = [...radarRows];
  const scored = rows.filter((r) => r.result.score != null);
  const median = scored.map((r) => r.result.score).sort((a, b) => a - b)[Math.floor(scored.length / 2)] ?? 0;
  const totalVol = rows.reduce((s, r) => s + num(r.row.pool.attributes.volume_usd?.h24), 0);
  const flaggedVol = rows.filter((r) => (r.result.score ?? 0) >= 65)
    .reduce((s, r) => s + num(r.row.pool.attributes.volume_usd?.h24), 0);
  const flaggedPct = totalVol ? Math.round((flaggedVol / totalVol) * 100) : 0;
  const pure = rows.filter((r) => (r.result.score ?? 0) >= 85).length;

  // Narrative heat: median score + share of volume per narrative.
  const byNarrative = new Map();
  for (const r of rows) {
    const n = r.row.narrative;
    if (!byNarrative.has(n)) byNarrative.set(n, []);
    byNarrative.get(n).push(r);
  }
  const heat = [...byNarrative.entries()].map(([name, rs]) => {
    const scores = rs.map((r) => r.result.score ?? 0).sort((a, b) => a - b);
    const med = scores[Math.floor(scores.length / 2)];
    const vol = rs.reduce((s, r) => s + num(r.row.pool.attributes.volume_usd?.h24), 0);
    return { name, count: rs.length, med, vol };
  }).sort((a, b) => b.med - a.med);

  const sorted = rows.sort((a, b) => {
    if (sortMode === 'solid') return (a.result.score ?? 999) - (b.result.score ?? 999);
    if (sortMode === 'volume') return num(b.row.pool.attributes.volume_usd?.h24) - num(a.row.pool.attributes.volume_usd?.h24);
    return (b.result.score ?? -1) - (a.result.score ?? -1);
  });

  app.innerHTML = `
  <section class="hero">
    <p class="kicker">Solana long tail · Liquidity audit</p>
    <h1>Is that volume <em>real?</em></h1>
    <p class="hero-lede">Beyond Solana's top 100, trackers rank tokens by volume and never ask where it came from. <strong>MIRAGE audits every long-tail pool</strong> — volume against liquidity, trades against unique traders, holders against supply — and scores how much of the action is likely a mirage.</p>
    ${sampleNote()}
    <form class="searchbox" id="search-form">
      <input id="search-input" type="search" placeholder="Audit any Solana token — name, symbol or contract address…" autocomplete="off" aria-label="Search tokens">
      <button class="btn" type="submit">Audit</button>
    </form>
    <div class="search-results" id="search-results"></div>
    <div class="stats">
      <div class="stat"><div class="stat-num">${rows.length}</div><div class="stat-label">Long-tail pools audited right now</div></div>
      <div class="stat"><div class="stat-num amber">${median}</div><div class="stat-label">Median Mirage Score (0 = solid, 100 = pure mirage)</div></div>
      <div class="stat"><div class="stat-num red">${flaggedPct}%</div><div class="stat-label">Of 24h volume sits in pools scoring ≥ 65 (mirage risk)</div></div>
      <div class="stat"><div class="stat-num teal">${pure}</div><div class="stat-label">Pools scoring ≥ 85 — pure mirage territory</div></div>
    </div>
  </section>

  <section class="section">
    <div class="section-head">
      <h2>Narrative heat</h2>
      <p class="sub">Which story is manufacturing the most mirage today? Median Mirage Score per narrative, from the pools below.</p>
    </div>
    <div class="heat">
      ${heat.map((h) => `
        <article class="heat-card">
          <h3>${esc(h.name)}</h3>
          <p class="heat-meta">${h.count} pools · ${fmtUsd(h.vol)} 24h volume</p>
          <div class="heat-bar"><div class="heat-fill" style="width:${h.med}%;background:${toneColor(h.med >= 85 ? 'mirage' : h.med >= 65 ? 'risk' : h.med >= 45 ? 'hazy' : h.med >= 25 ? 'real' : 'solid')}"></div></div>
          <p class="heat-verdict" style="color:${toneColor(h.med >= 85 ? 'mirage' : h.med >= 65 ? 'risk' : h.med >= 45 ? 'hazy' : h.med >= 25 ? 'real' : 'solid')}">MEDIAN SCORE ${h.med}</p>
        </article>`).join('')}
    </div>
    <p class="attrib-line">Data by CoinGecko API · trending + new Solana pools, filtered to the long tail (FDV &lt; $100M)</p>
  </section>

  <section class="section">
    <div class="section-head">
      <h2>Today's audit</h2>
      <div class="sortbar" role="group" aria-label="Sort pools">
        ${[['mirage', 'Most mirage'], ['solid', 'Most solid'], ['volume', 'By volume']].map(([k, label]) =>
          `<button class="chip ${sortMode === k ? 'on' : ''}" data-sort="${k}">${label}</button>`).join('')}
      </div>
    </div>
    <div class="radar">
      ${sorted.map(({ row, result }) => tokenCard(row, result)).join('')}
    </div>
    <p class="attrib-line">Data by CoinGecko API · Score methodology is fully public — <a href="#/methodology">audit the auditor</a></p>
  </section>`;

  app.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
    sortMode = b.dataset.sort;
    renderRadar();
    document.querySelector('.radar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));

  const form = document.getElementById('search-form');
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const q = document.getElementById('search-input').value.trim();
    const box = document.getElementById('search-results');
    if (!q) return;
    box.innerHTML = '<p class="muted">Searching Solana pools…</p>';
    try {
      const hits = await searchPools(q);
      setBadge();
      box.innerHTML = hits.length ? hits.map((r) => `
        <a class="search-hit" href="${tokenLink(r)}">
          <span><strong>${esc(r.token.name || r.token.symbol || 'Unknown')}</strong> <span class="mono" style="color:var(--amber)">${esc(r.token.symbol || '')}</span>
          <span class="muted"> · ${esc(r.dexName)} · liq ${fmtUsd(num(r.pool.attributes.reserve_in_usd))}</span></span>
          <span class="mono muted">audit →</span>
        </a>`).join('')
        : '<p class="muted">No Solana pools found for that search.</p>';
    } catch (e) {
      box.innerHTML = `<p class="muted">Search failed (${esc(e.message)}).</p>`;
    }
  });
}

function tokenCard(row, result) {
  const a = row.pool.attributes;
  const tone = result.verdict.tone;
  const chg = num(a.price_change_percentage?.h24);
  return `
  <a class="token-card" href="${tokenLink(row)}">
    <div class="score-pill">
      <div class="score-num" style="color:${toneColor(tone)}">${result.score ?? '—'}</div>
      <div class="score-band" style="color:${toneColor(tone)}">${result.verdict.band}</div>
    </div>
    <div class="token-id">
      <h3>${esc(row.token.name || 'Unknown token')}</h3>
      <span class="sym">${esc(row.token.symbol || '')}</span>
      <p class="meta">${esc(row.narrative)} · ${esc(row.dexName)} · ${ageLabel(a.pool_created_at)}</p>
    </div>
    <p class="insight">${esc(result.insight)}</p>
    <dl class="nums">
      <dt>Price</dt><dd>${fmtPrice(num(a.base_token_price_usd))}</dd>
      <dt>24h</dt><dd style="color:${chg >= 0 ? 'var(--teal)' : 'var(--red)'}">${chg >= 0 ? '+' : ''}${chg.toFixed(1)}%</dd>
      <dt>Volume</dt><dd>${fmtUsd(num(a.volume_usd?.h24))}</dd>
      <dt>Liquidity</dt><dd>${fmtUsd(num(a.reserve_in_usd))}</dd>
    </dl>
    <div class="spark-wrap"><span class="mono" style="color:var(--faint);font-size:11px">VOL/LIQ ${result.factors.volLiq.raw.ratio.toFixed(2)}×</span></div>
  </a>`;
}

/* ---------------- Token report ---------------- */
async function viewReport(tokenAddress, poolAddress) {
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.remove('active'));
  app.innerHTML = `<div class="loading"><div class="loading-bar"></div><p>Auditing pool…</p></div>`;
  let data;
  try {
    data = await loadReport(tokenAddress, poolAddress);
  } catch (e) {
    app.innerHTML = `<div class="error-box"><h2>Token not found</h2><p class="muted">No Solana pool could be loaded for that address (${esc(e.message)}).</p><p><a href="#/">← Back to the radar</a></p></div>`;
    return;
  }
  setBadge();
  const { row, ohlcv, trades } = data;
  const result = scoreOf(row);
  const a = row.pool.attributes;
  const info = row.info;
  const tone = result.verdict.tone;

  const dist = info?.holders?.distribution_percentage;
  const donutParts = dist ? [
    { label: 'Top 10 wallets', value: num(dist.top_10) },
    { label: 'Wallets 11–20', value: num(dist['11_20'] ?? dist['11_30']) },
    { label: 'Wallets 21–40', value: num(dist['21_40'] ?? dist['31_50']) },
    { label: 'Everyone else', value: num(dist.rest) },
  ] : null;

  const walletCounts = new Map();
  for (const t of trades) {
    const w = t.attributes.tx_from_address;
    walletCounts.set(w, (walletCounts.get(w) || 0) + 1);
  }
  const repeatWallets = [...walletCounts.values()].filter((c) => c > 1).length;

  app.innerHTML = `
  <p style="padding-top:26px"><a class="backlink" href="#/">← RADAR</a></p>
  <section class="report-hero">
    <div>
      <p class="kicker">${esc(row.narrative)} · ${esc(row.dexName)} · ${ageLabel(a.pool_created_at)}</p>
      <h1>${esc(row.token.name || 'Unknown token')} <span class="mono" style="font-size:.42em;color:var(--amber)">${esc(row.token.symbol || '')}</span></h1>
      <p class="verdict-line"><strong style="color:${toneColor(tone)}">${result.verdict.label}.</strong> ${esc(result.insight)}</p>
      ${sampleNote()}
      <dl class="nums" style="max-width:460px;margin-top:20px">
        <dt>Price</dt><dd>${fmtPrice(num(a.base_token_price_usd))}</dd>
        <dt>24h volume</dt><dd>${fmtUsd(num(a.volume_usd?.h24))}</dd>
        <dt>Liquidity</dt><dd>${fmtUsd(num(a.reserve_in_usd))}</dd>
        <dt>FDV</dt><dd>${fmtUsd(num(a.fdv_usd))}</dd>
        <dt>Trades 24h</dt><dd>${fmtInt((a.transactions?.h24?.buys || 0) + (a.transactions?.h24?.sells || 0))}</dd>
        <dt>Unique traders</dt><dd>${fmtInt((a.transactions?.h24?.buyers || 0) + (a.transactions?.h24?.sellers || 0))}</dd>
      </dl>
      <p class="mono muted" style="font-size:12px;margin-top:16px;word-break:break-all">Token ${esc(row.tokenAddress)}<br>Pool ${esc(a.address)}</p>
      <div class="share-row">
        <button class="btn" id="copy-link">Copy report link</button>
        <a class="btn ghost" href="#/methodology">How the score works</a>
      </div>
      <p class="attrib-line">Data by CoinGecko API</p>
    </div>
    <div class="gauge-card">
      ${gaugeSvg(result.score, tone)}
      <span class="band-chip" style="color:${toneColor(tone)}">${result.verdict.band}</span>
      <p class="muted" style="font-size:13.5px;margin:14px 0 0">Score coverage: ${result.coverage}% of factor weight backed by data fields.${result.coverage < 100 ? ' Missing factors are excluded, never guessed.' : ''}</p>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>The audit, factor by factor</h2>
      <p class="sub">Every sub-score shows its raw inputs. Disagree with a weight? The formula is public.</p></div>
    ${FACTORS.map((f) => {
      const fac = result.factors[f.key];
      const ftone = fac.score == null ? 'unknown' : fac.score >= 85 ? 'mirage' : fac.score >= 65 ? 'risk' : fac.score >= 45 ? 'hazy' : fac.score >= 25 ? 'real' : 'solid';
      return `<article class="factor">
        <div class="factor-head">
          <h3>${f.label} <span class="factor-weight">weight ${f.weight}%</span></h3>
          <span class="factor-score" style="color:${toneColor(ftone)}">${fac.score == null ? 'n/a' : Math.round(fac.score)}</span>
        </div>
        <div class="factor-bar"><div class="factor-fill" style="width:${fac.score ?? 0}%;background:${toneColor(ftone)}"></div></div>
        <p>${esc(fac.explain)}</p>
      </article>`;
    }).join('')}
    <p class="attrib-line">Data by CoinGecko API · pool, transactions, holder distribution, GT Score and authority flags</p>
  </section>

  <section class="section">
    <div class="grid2">
      <article class="card">
        <h3>Price &amp; volume, last 48 hours</h3>
        <p class="sub">Hourly OHLCV for this pool. Mirage volume often prints tall bars on a flat, thin book.</p>
        ${ohlcvSvg(ohlcv)}
        <p class="attrib-line">Data by CoinGecko API · pool OHLCV endpoint</p>
      </article>
      <article class="card">
        <h3>Who holds the supply?</h3>
        <p class="sub">${info?.holders?.count ? `${fmtInt(info.holders.count)} holders on record.` : 'Holder data unavailable.'} Concentration is exit risk: few wallets can end the story.</p>
        ${donutParts ? `<div class="donut-wrap">${donutSvg(donutParts)}
          <ul class="legend">${donutParts.map((p, i) => `<li><i style="background:${['#ff5c5c', '#f5b041', '#7ee787', '#2dd4bf'][i]}"></i>${p.label} — <strong>${p.value.toFixed(1)}%</strong></li>`).join('')}</ul></div>`
        : '<p class="muted">No distribution data returned for this token.</p>'}
        <div class="badges">
          ${info ? `
            <span class="badge ${info.mint_authority === 'yes' ? 'warn' : 'ok'}">Mint authority: ${esc(info.mint_authority ?? 'unknown')}</span>
            <span class="badge ${info.freeze_authority === 'yes' ? 'warn' : 'ok'}">Freeze authority: ${esc(info.freeze_authority ?? 'unknown')}</span>
            <span class="badge">GT Score: ${typeof info.gt_score === 'number' ? info.gt_score.toFixed(0) : '—'}/100</span>
            ${info.developer_holding_percentage != null ? `<span class="badge ${num(info.developer_holding_percentage) > 10 ? 'warn' : ''}">Developer holds ${num(info.developer_holding_percentage).toFixed(1)}%</span>` : ''}
          ` : '<span class="badge">Trust metadata unavailable</span>'}
        </div>
        <p class="attrib-line">Data by CoinGecko API · token info endpoint</p>
      </article>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>Recent trades tape</h2>
      <p class="sub">${trades.length ? `${repeatWallets} of ${walletCounts.size} wallets in this tape traded more than once. Repeat wallets are marked — loops leave fingerprints.` : 'No recent trades returned.'}</p></div>
    ${trades.length ? `<div class="card" style="overflow-x:auto"><table class="tape">
      <thead><tr><th>Time</th><th>Side</th><th>Size (USD)</th><th>Wallet</th><th></th></tr></thead>
      <tbody>${trades.slice(0, 15).map((t) => {
        const at = t.attributes;
        const w = at.tx_from_address || '';
        const repeats = walletCounts.get(w) || 1;
        return `<tr>
          <td>${new Date(at.block_timestamp).toLocaleTimeString('en-US', { hour12: false })}</td>
          <td class="${at.kind === 'buy' ? 'buy' : 'sell'}">${esc((at.kind || '').toUpperCase())}</td>
          <td>${fmtUsd(num(at.volume_in_usd))}</td>
          <td>${esc(w.slice(0, 6))}…${esc(w.slice(-4))}</td>
          <td>${repeats > 1 ? `<span class="repeat">×${repeats} in tape</span>` : ''}</td>
        </tr>`;
      }).join('')}</tbody></table>
      <p class="attrib-line">Data by CoinGecko API · pool trades endpoint</p></div>` : ''}
  </section>`;

  document.getElementById('copy-link')?.addEventListener('click', async (ev) => {
    try {
      await navigator.clipboard.writeText(location.href);
      ev.target.textContent = 'Link copied ✓';
    } catch { ev.target.textContent = location.href; }
  });
  window.scrollTo({ top: 0 });
}

/* ---------------- Methodology ---------------- */
async function viewMethodology() {
  await ensureMode();
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === 'methodology'));
  setBadge();
  app.innerHTML = `
  <section class="hero" style="padding-bottom:6px">
    <p class="kicker">Methodology</p>
    <h1>Audit the <em>auditor.</em></h1>
    <p class="hero-lede">The Mirage Score is only useful if you can check it. This page publishes the exact formula, the exact endpoints, and the honest limitations.</p>
    ${sampleNote()}
  </section>
  <article class="prose">
    <h2>The thesis</h2>
    <p>Solana's long tail — thousands of tokens outside the top 100 — is ranked everywhere by 24h volume. But volume is the easiest number to fake: churn a thin pool, loop a handful of wallets, and a dead token looks alive. MIRAGE asks a different question: <strong>does the volume agree with the liquidity, the traders and the holders?</strong> When those witnesses disagree, you are probably looking at a mirage.</p>

    <h2>The score</h2>
    <p>Six factors, each scored 0–100 (higher = more mirage), combined as a weighted mean. If a factor's data is missing, it is excluded and the remaining weights renormalize — the report shows the coverage percentage. Nothing is imputed.</p>
    <div class="formula">Mirage Score = Σ(factor score × weight) / Σ(weights with data)</div>
    <table class="spec">
      <thead><tr><th>Factor</th><th>Weight</th><th>What it measures</th><th>CoinGecko fields</th></tr></thead>
      <tbody>
        <tr><td>Volume vs. liquidity</td><td>25%</td><td>24h volume ÷ liquidity reserve, log-scaled. Healthy pools turn over a fraction of their reserve daily; multiples imply churn.</td><td><code>volume_usd.h24</code>, <code>reserve_in_usd</code></td></tr>
        <tr><td>Trader loop</td><td>20%</td><td>Trades per unique trader in 24h. Wash loops inflate trade count without new wallets.</td><td><code>transactions.h24</code> buys/sells vs buyers/sellers</td></tr>
        <tr><td>Holder concentration</td><td>15%</td><td>Share of supply in the top 10 wallets, plus a penalty when the developer wallet holds &gt;5%.</td><td><code>holders.distribution_percentage</code>, <code>developer_holding_percentage</code></td></tr>
        <tr><td>Exit depth</td><td>15%</td><td>Reserve size, log-scaled, with the estimated price impact of a $1,000 sell shown in the report.</td><td><code>reserve_in_usd</code></td></tr>
        <tr><td>Trust signals</td><td>15%</td><td>GeckoTerminal GT Score inverted, plus penalties for active mint/freeze authority or a honeypot flag.</td><td><code>gt_score</code>, <code>mint_authority</code>, <code>freeze_authority</code>, <code>is_honeypot</code></td></tr>
        <tr><td>Pool age</td><td>10%</td><td>Younger pools have no track record; log-scaled from hours to a year.</td><td><code>pool_created_at</code></td></tr>
      </tbody>
    </table>
    <h3>Verdict bands</h3>
    <table class="spec">
      <thead><tr><th>Score</th><th>Band</th><th>Reading</th></tr></thead>
      <tbody>
        <tr><td>0–24</td><td>SOLID</td><td>Volume, traders and liquidity tell a consistent story.</td></tr>
        <tr><td>25–44</td><td>MOSTLY REAL</td><td>Some stretch, nothing structural.</td></tr>
        <tr><td>45–64</td><td>HAZY</td><td>Verify before trusting the volume.</td></tr>
        <tr><td>65–84</td><td>MIRAGE RISK</td><td>Multiple witnesses disagree with the headline volume.</td></tr>
        <tr><td>85–100</td><td>PURE MIRAGE</td><td>The activity is almost certainly manufactured or exit-proof.</td></tr>
      </tbody>
    </table>

    <h2>Which tokens are “long tail” here?</h2>
    <p>The radar merges CoinGecko's trending and new Solana pools, then keeps pools with FDV under $100M and a non-stable base token — a practical proxy for “outside the top 100” using onchain fields. Any Solana token can also be audited directly through search, whatever its size.</p>

    <h2>Endpoints used (Demo plan)</h2>
    <table class="spec">
      <thead><tr><th>Endpoint</th><th>Used for</th></tr></thead>
      <tbody>
        <tr><td><code>/onchain/networks/solana/trending_pools</code></td><td>Radar universe</td></tr>
        <tr><td><code>/onchain/networks/solana/new_pools</code></td><td>Fresh pools entering the long tail</td></tr>
        <tr><td><code>/onchain/networks/solana/tokens/{address}/info</code></td><td>Holders, GT Score, authorities, categories</td></tr>
        <tr><td><code>/onchain/networks/solana/tokens/{address}/pools</code></td><td>Report pool resolution</td></tr>
        <tr><td><code>/onchain/networks/solana/pools/{pool}/ohlcv/hour</code></td><td>48h price/volume chart</td></tr>
        <tr><td><code>/onchain/networks/solana/pools/{pool}/trades</code></td><td>Trades tape, repeat-wallet detection</td></tr>
        <tr><td><code>/onchain/search/pools</code></td><td>Audit-any-token search</td></tr>
      </tbody>
    </table>
    <p>All calls go through a same-origin serverless proxy that holds the API key server-side and caches responses for five minutes, respecting Demo limits (100 calls/min, 10,000 credits/month). The key never reaches the browser or the repository.</p>

    <h2>Limitations, honestly</h2>
    <ul>
      <li><strong>Heuristic, not proof.</strong> A high score means the witnesses disagree; it does not prove wash trading or intent. Legitimate market making can look loopy.</li>
      <li><strong>One pool at a time.</strong> The score audits the token's main pool shown; liquidity split across many pools can distort ratios.</li>
      <li><strong>Holder data is beta</strong> in the API and can lag; distribution includes CEX and treasury wallets.</li>
      <li><strong>Unique traders ≠ unique humans.</strong> Sybil wallets make loops look broader than they are, so the trader-loop factor is a floor, not a ceiling.</li>
      <li><strong>Sample mode is invented.</strong> When no API key is connected, the site runs on clearly-labelled sample tokens with the exact API shape. Sample scores demonstrate the method, not real tokens.</li>
    </ul>
    <p class="attrib-line">Data by CoinGecko API · MIRAGE is an audit tool, not financial advice.</p>
  </article>`;
  window.scrollTo({ top: 0 });
}

/* ---------------- Router ---------------- */
function route() {
  const hash = location.hash || '#/';
  const [path, qs] = hash.slice(1).split('?');
  const params = new URLSearchParams(qs || '');
  if (path === '/' || path === '') viewRadar();
  else if (path === '/methodology') viewMethodology();
  else if (path.startsWith('/token/')) viewReport(decodeURIComponent(path.slice(7)), params.get('pool'));
  else viewRadar();
}
window.addEventListener('hashchange', route);
route();
