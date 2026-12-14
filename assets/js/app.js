import { loadRadar, loadReport, searchPools, getMode, getSource, ensureMode } from './data.js';
import { mirageScore, FACTORS, num, fmtUsd, fmtPrice, fmtInt } from './score.js';
import {
  BANDS, median, percentileRank, bandDistribution, contributions,
  exitQuote, tapeStats, ohlcvStats, extractMetrics,
} from './analytics.js';
import { gaugeSvg, ohlcvSvg, donutSvg, toneColor, esc } from './charts.js';

const app = document.getElementById('app');
const badge = document.getElementById('mode-badge');

function setBadge() {
  const m = getMode();
  const src = getSource();
  badge.textContent = m === 'live'
    ? (src === 'geckoterminal-fallback' ? '● LIVE · GECKOTERMINAL' : '● LIVE DATA')
    : m === 'sample' ? '◆ SAMPLE DATA' : '…';
  badge.className = `mode-badge ${m}`;
  badge.title = src === 'geckoterminal-fallback'
    ? 'Live data via the public GeckoTerminal API (CoinGecko onchain) — no API key connected'
    : 'Data mode';
}
const sampleNote = () => getMode() === 'sample'
  ? `<p class="sample-note"><span>◆</span><span><strong>Sample mode.</strong> The data proxy is unreachable, so you are seeing invented tokens in the exact API shape. With the proxy up, this page shows live Solana data automatically.</span></p>`
  : '';
const sourceNote = () => getSource() === 'geckoterminal-fallback'
  ? 'Live via public GeckoTerminal API (CoinGecko onchain) — connect a CoinGecko key for the primary source.'
  : '';

const scoreOf = (row) => mirageScore(row.pool, row.info);
const tokenLink = (row) => `#/token/${row.tokenAddress}?pool=${row.pool.attributes.address}`;
const ageLabel = (iso) => {
  const d = (Date.now() - Date.parse(iso)) / 86400e3;
  if (!Number.isFinite(d)) return 'age unknown';
  return d < 1 ? `${(d * 24).toFixed(0)}h old` : d < 90 ? `${d.toFixed(0)}d old` : `${(d / 30).toFixed(1)}mo old`;
};
const toneForScore = (s) => s == null ? 'unknown'
  : s >= 85 ? 'mirage' : s >= 65 ? 'risk' : s >= 45 ? 'hazy' : s >= 25 ? 'real' : 'solid';
const timeLabel = (d) => d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });

function skeletonHero(note) {
  return `<section class="hero"><div class="hero-grid">
    <div>
      <p class="kicker">Solana long tail · Liquidity audit</p>
      <h1>Is that volume <em>real?</em></h1>
      <p class="hero-lede">Beyond Solana's top 100, trackers rank tokens by volume and never ask where it came from. <strong>MIRAGE audits every long-tail pool</strong> — volume against liquidity, trades against unique traders, holders against supply.</p>
      <div class="skel" style="height:54px;max-width:680px"></div>
      <p class="loading-note">${esc(note)}</p>
    </div>
    <div class="verdict-card" aria-hidden="true">
      <h2>Today's audit</h2>
      <div class="skel" style="height:34px;margin-bottom:12px"></div>
      <div class="skel" style="height:16px;margin-bottom:12px"></div>
      <div class="skel" style="height:64px"></div>
      <p class="fresh">Scanning trending + new Solana pools…</p>
    </div>
  </div></section>`;
}

function errorView(title, err, retryHash) {
  app.innerHTML = `<div class="error-box" role="alert">
    <h2>${esc(title)}</h2>
    <p class="muted">${esc(err?.message || 'Something went wrong.')}</p>
    <div class="share-row">
      <button class="btn" id="retry-btn">Retry</button>
      <a class="btn ghost" href="#/">Back to the radar</a>
    </div></div>`;
  document.getElementById('retry-btn')?.addEventListener('click', () => {
    if (location.hash === retryHash) route(); else location.hash = retryHash;
  });
}

/* ---------------- Radar ---------------- */
let radarRows = null; // [{row, result}]
let fetchedAt = null;
let sortMode = 'mirage';
let bandFilter = 'ALL';
let narrativeFilter = 'ALL';
let searchQuery = '';
const compareSet = new Set(); // pool addresses, max 3

async function viewRadar() {
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === 'radar'));
  if (!radarRows) app.innerHTML = skeletonHero('Scanning the long tail — trending + new pools, then a six-factor audit each…');
  try {
    radarRows = (await loadRadar()).map((row) => ({ row, result: scoreOf(row) }));
    fetchedAt = new Date();
    cachePeerContext();
  } catch (e) {
    setBadge();
    errorView('Could not load the radar', e, '#/');
    return;
  }
  setBadge();
  renderRadar();
}

function cachePeerContext() {
  try {
    sessionStorage.setItem('mirage-radar-v1', JSON.stringify(radarRows.map(({ row, result }) => ({
      pool: row.pool.attributes.address, ...extractMetrics(row, result),
    }))));
  } catch { /* private mode etc. — peer context is optional */ }
}

function renderRadar() {
  const rows = radarRows;
  const scores = rows.map((r) => r.result.score).filter((s) => s != null);
  const med = median(scores) ?? 0;
  const totalVol = rows.reduce((s, r) => s + num(r.row.pool.attributes.volume_usd?.h24), 0);
  const flagged = rows.filter((r) => (r.result.score ?? 0) >= 65);
  const flaggedVol = flagged.reduce((s, r) => s + num(r.row.pool.attributes.volume_usd?.h24), 0);
  const flaggedPct = totalVol ? Math.round((flaggedVol / totalVol) * 100) : 0;
  const pure = rows.filter((r) => (r.result.score ?? 0) >= 85).length;
  const dist = bandDistribution(rows);
  const worst = [...rows].sort((a, b) => (b.result.score ?? -1) - (a.result.score ?? -1))[0];
  const solidest = [...rows].sort((a, b) => (a.result.score ?? 999) - (b.result.score ?? 999))[0];

  const byNarrative = new Map();
  for (const r of rows) {
    if (!byNarrative.has(r.row.narrative)) byNarrative.set(r.row.narrative, []);
    byNarrative.get(r.row.narrative).push(r);
  }
  const heat = [...byNarrative.entries()].map(([name, rs]) => ({
    name, count: rs.length,
    med: median(rs.map((r) => r.result.score ?? 0)) ?? 0,
    vol: rs.reduce((s, r) => s + num(r.row.pool.attributes.volume_usd?.h24), 0),
    flaggedShare: rs.length ? Math.round((rs.filter((r) => (r.result.score ?? 0) >= 65).length / rs.length) * 100) : 0,
  })).sort((a, b) => b.med - a.med);

  const visible = rows
    .filter((r) => bandFilter === 'ALL' || r.result.verdict.band === bandFilter)
    .filter((r) => narrativeFilter === 'ALL' || r.row.narrative === narrativeFilter)
    .sort((a, b) => {
      const ma = extractMetrics(a.row, a.result), mb = extractMetrics(b.row, b.result);
      if (sortMode === 'solid') return (a.result.score ?? 999) - (b.result.score ?? 999);
      if (sortMode === 'volume') return mb.vol24 - ma.vol24;
      if (sortMode === 'liquidity') return mb.reserve - ma.reserve;
      if (sortMode === 'churn') return mb.ratio - ma.ratio;
      if (sortMode === 'youngest') return ma.ageDays - mb.ageDays;
      return (b.result.score ?? -1) - (a.result.score ?? -1);
    });

  app.innerHTML = `
  <section class="hero">
    <div class="hero-grid">
      <div>
        <p class="kicker">Solana long tail · Liquidity audit</p>
        <h1>Is that volume <em>real?</em></h1>
        <p class="hero-lede">Beyond Solana's top 100, trackers rank tokens by volume and never ask where it came from. <strong>MIRAGE audits every long-tail pool</strong> — volume against liquidity, trades against unique traders, holders against supply — and scores how much of the action is likely a mirage.</p>
        <p class="read-strip"><span><b>0</b> = solid ground</span><span><b>100</b> = pure mirage</span><span>6 factors · raw inputs shown</span><span>Data by CoinGecko API</span></p>
        ${sampleNote()}
        <form class="searchbox" id="search-form">
          <input id="search-input" type="search" value="${esc(searchQuery)}" placeholder="Audit any Solana token — name, symbol or contract address…" autocomplete="off" aria-label="Search tokens">
          <button class="btn" type="submit">Audit</button>
        </form>
        <div class="search-results" id="search-results" aria-live="polite"></div>
      </div>
      <aside class="verdict-card" aria-label="Today's audit at a glance">
        <h2>Today's audit · at a glance</h2>
        <p class="verdict-big">${flaggedPct}% of today's long-tail volume sits in <em>mirage-risk</em> pools.</p>
        <p class="verdict-sub">${fmtUsd(flaggedVol)} of ${fmtUsd(totalVol)} in 24h volume scored ≥ 65 across ${rows.length} pools. Median Mirage Score: <strong>${med}</strong>.</p>
        <div class="dist-bar" role="img" aria-label="Score distribution: ${dist.map((d) => `${d.band} ${d.count} pools`).join(', ')}">
          ${dist.map((d) => `<div class="dist-seg" style="width:${d.poolShare}%;background:${toneColor(d.tone)}" title="${d.band}: ${d.count} pools"></div>`).join('')}
        </div>
        <div class="dist-legend">
          ${dist.map((d) => `<span><i style="background:${toneColor(d.tone)}"></i>${d.band} · ${d.count}</span>`).join('')}
        </div>
        <div class="extremes">
          ${worst ? `<a class="extreme" href="${tokenLink(worst.row)}"><span><span class="tag">MOST MIRAGE TODAY</span><strong>${esc(worst.row.token.name || worst.row.token.symbol || 'Unknown')}</strong> <span class="mono muted">${esc(worst.row.token.symbol || '')}</span></span><span class="sc" style="color:${toneColor(toneForScore(worst.result.score))}">${worst.result.score ?? '—'}</span></a>` : ''}
          ${solidest && solidest !== worst ? `<a class="extreme" href="${tokenLink(solidest.row)}"><span><span class="tag">MOST SOLID TODAY</span><strong>${esc(solidest.row.token.name || solidest.row.token.symbol || 'Unknown')}</strong> <span class="mono muted">${esc(solidest.row.token.symbol || '')}</span></span><span class="sc" style="color:${toneColor(toneForScore(solidest.result.score))}">${solidest.result.score ?? '—'}</span></a>` : ''}
        </div>
        <p class="fresh">Updated ${fetchedAt ? timeLabel(fetchedAt) : '—'} local · 5-min edge cache · ${esc(sourceNote() || 'Data by CoinGecko API')}</p>
      </aside>
    </div>
    <div class="stats">
      <div class="stat"><div class="stat-num">${rows.length}</div><div class="stat-label">Long-tail pools audited right now</div></div>
      <div class="stat"><div class="stat-num amber">${med}</div><div class="stat-label">Median Mirage Score (0 = solid, 100 = pure mirage)</div></div>
      <div class="stat"><div class="stat-num red">${fmtUsd(flaggedVol)}</div><div class="stat-label">24h volume in mirage-risk pools (score ≥ 65) — ${flaggedPct}% of the radar</div></div>
      <div class="stat"><div class="stat-num teal">${pure}</div><div class="stat-label">Pools scoring ≥ 85 — pure mirage territory</div></div>
    </div>
  </section>

  <section class="section">
    <div class="section-head">
      <h2>Narrative heat</h2>
      <p class="sub">Which story is manufacturing the most mirage today? Median score and flagged share per narrative, from the pools below.</p>
    </div>
    <div class="heat">
      ${heat.map((h) => `
        <article class="heat-card">
          <h3>${esc(h.name)}</h3>
          <p class="heat-meta">${h.count} pools · ${fmtUsd(h.vol)} 24h volume · ${h.flaggedShare}% flagged ≥ 65</p>
          <div class="heat-bar"><div class="heat-fill" style="width:${h.med}%;background:${toneColor(toneForScore(h.med))}"></div></div>
          <p class="heat-verdict" style="color:${toneColor(toneForScore(h.med))}">MEDIAN SCORE ${h.med}</p>
        </article>`).join('')}
    </div>
    <p class="attrib-line">Data by CoinGecko API · trending + new Solana pools, filtered to the long tail (FDV &lt; $100M)</p>
  </section>

  <section class="section" id="compare-section" ${compareSet.size >= 2 ? '' : 'hidden'}>
    <div class="section-head">
      <h2>Side by side</h2>
      <p class="sub">The same witnesses, cross-examined. Green = strongest in row, pink = weakest. Lower is more real for every row except liquidity and coverage.</p>
    </div>
    <div id="compare-slot">${compareSet.size >= 2 ? compareTable() : ''}</div>
    <p class="attrib-line">Data by CoinGecko API · same six-factor audit for every pool</p>
  </section>

  <section class="section">
    <div class="section-head">
      <h2>Today's audit</h2>
      <div class="sortbar" role="group" aria-label="Sort pools">
        ${[['mirage', 'Most mirage'], ['solid', 'Most solid'], ['volume', 'By volume'], ['liquidity', 'By liquidity'], ['churn', 'Vol/Liq churn'], ['youngest', 'Youngest']].map(([k, label]) =>
          `<button class="chip ${sortMode === k ? 'on' : ''}" data-sort="${k}" aria-pressed="${sortMode === k}">${label}</button>`).join('')}
      </div>
    </div>
    <div class="filterbar">
      <span class="flabel">Verdict</span>
      ${['ALL', ...BANDS.map((b) => b.band)].map((b) =>
        `<button class="chip ${bandFilter === b ? 'on' : ''}" data-band="${b}" aria-pressed="${bandFilter === b}">${b === 'ALL' ? 'All' : b}</button>`).join('')}
      <label class="flabel" for="narrative-select">Narrative</label>
      <select id="narrative-select">
        <option value="ALL">All narratives</option>
        ${heat.map((h) => `<option value="${esc(h.name)}" ${narrativeFilter === h.name ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}
      </select>
      <span class="result-count">${visible.length} of ${rows.length} pools · pick up to 3 to compare</span>
    </div>
    ${visible.length ? `<div class="radar">${visible.map(({ row, result }) => tokenCard(row, result)).join('')}</div>`
      : `<div class="empty-box"><p><strong>No pools match that filter.</strong></p><p>Try a wider verdict band or another narrative.</p><button class="btn ghost" id="reset-filters">Reset filters</button></div>`}
    <p class="attrib-line">Data by CoinGecko API · Score methodology is fully public — <a href="#/methodology">audit the auditor</a></p>
  </section>
  <div id="compare-tray-slot">${compareTray()}</div>`;

  wireRadar();
}

function compareTray() {
  if (!compareSet.size) return '';
  const names = [...compareSet].map((addr) => {
    const e = radarRows.find((r) => r.row.pool.attributes.address === addr);
    return e ? (e.row.token.symbol || e.row.token.name || 'pool') : 'pool';
  });
  return `<div class="compare-tray" role="status">
    <span>Comparing <strong>${esc(names.join(' · '))}</strong>${compareSet.size < 2 ? ' — pick one more' : ''}</span>
    ${compareSet.size >= 2 ? '<button class="btn" id="tray-view">View side by side</button>' : ''}
    <button class="clear" id="tray-clear">Clear</button>
  </div>`;
}

function compareTable() {
  const entries = [...compareSet]
    .map((addr) => radarRows.find((r) => r.row.pool.attributes.address === addr))
    .filter(Boolean);
  if (entries.length < 2) return '';
  const ms = entries.map((e) => extractMetrics(e.row, e.result));
  const rowDef = [
    ['Mirage Score', ms.map((m) => m.score), (v) => v ?? '—', 'low'],
    ['Verdict', ms.map((m) => m.band), (v) => v, null],
    ['24h volume', ms.map((m) => m.vol24), fmtUsd, null],
    ['Liquidity reserve', ms.map((m) => m.reserve), fmtUsd, 'high'],
    ['Volume ÷ liquidity', ms.map((m) => m.ratio), (v) => `${v.toFixed(2)}×`, 'low'],
    ['Trades per trader', ms.map((m) => m.tpt), (v) => v.toFixed(2), 'low'],
    ['Unique traders 24h', ms.map((m) => m.traders), fmtInt, 'high'],
    ['Top-10 holder share', ms.map((m) => m.top10), (v) => v == null ? 'n/a' : `${v.toFixed(1)}%`, 'low'],
    ['$1,000 sell impact', ms.map((m) => m.impact1k), (v) => `≈${v.toFixed(1)}%`, 'low'],
    ['Pool age', ms.map((m) => m.ageDays), (v) => v < 1 ? `${(v * 24).toFixed(0)}h` : `${v.toFixed(0)}d`, 'high'],
    ['Score coverage', ms.map((m) => m.coverage), (v) => `${v}%`, 'high'],
  ];
  const factorRows = FACTORS.map((f) => [
    f.label,
    entries.map((e) => e.result.factors[f.key].score),
    (v) => v == null ? 'n/a' : String(Math.round(v)),
    'low',
  ]);
  const renderRow = ([label, values, fmt, better], isFactor = false) => {
    const numsOnly = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
    const best = better && numsOnly.length > 1 ? (better === 'low' ? Math.min(...numsOnly) : Math.max(...numsOnly)) : null;
    const worst = better && numsOnly.length > 1 ? (better === 'low' ? Math.max(...numsOnly) : Math.min(...numsOnly)) : null;
    return `<tr><td>${esc(label)}</td>${values.map((v) => {
      const cls = typeof v === 'number' && best !== null && best !== worst
        ? (v === best ? 'best' : v === worst ? 'worst' : '') : '';
      const bar = isFactor && typeof v === 'number'
        ? `<div class="mini-bar"><div class="mini-fill" style="width:${v}%;background:${toneColor(toneForScore(v))}"></div></div>` : '';
      return `<td class="${cls}">${esc(String(fmt(v)))}${bar}</td>`;
    }).join('')}</tr>`;
  };
  return `<div class="table-scroll"><table class="compare">
    <thead><tr><th>Metric</th>${entries.map((e) =>
      `<th><a href="${tokenLink(e.row)}">${esc(e.row.token.name || 'Unknown')}</a><br><span class="mono muted" style="font-size:12px">${esc(e.row.token.symbol || '')} · ${esc(e.row.dexName)}</span></th>`).join('')}</tr></thead>
    <tbody>
      ${rowDef.map(renderRow).join('')}
      <tr><td colspan="${entries.length + 1}" style="font-family:var(--mono);font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--faint)">Factor sub-scores (0–100, higher = more mirage)</td></tr>
      ${factorRows.map((r) => renderRow(r, true)).join('')}
    </tbody></table></div>`;
}

function wireRadar() {
  app.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
    sortMode = b.dataset.sort; renderRadar();
    document.querySelector('.radar, .empty-box')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  app.querySelectorAll('[data-band]').forEach((b) => b.addEventListener('click', () => {
    bandFilter = b.dataset.band; renderRadar();
  }));
  document.getElementById('narrative-select')?.addEventListener('change', (e) => {
    narrativeFilter = e.target.value; renderRadar();
  });
  document.getElementById('reset-filters')?.addEventListener('click', () => {
    bandFilter = 'ALL'; narrativeFilter = 'ALL'; renderRadar();
  });
  app.querySelectorAll('[data-compare]').forEach((b) => b.addEventListener('click', () => {
    const addr = b.dataset.compare;
    if (compareSet.has(addr)) compareSet.delete(addr);
    else if (compareSet.size >= 3) { b.textContent = 'Max 3 — clear one'; setTimeout(renderRadar, 900); return; }
    else compareSet.add(addr);
    renderRadar();
  }));
  document.getElementById('tray-clear')?.addEventListener('click', () => { compareSet.clear(); renderRadar(); });
  document.getElementById('tray-view')?.addEventListener('click', () => {
    document.getElementById('compare-section')?.scrollIntoView({ behavior: 'smooth' });
  });

  const form = document.getElementById('search-form');
  form?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const q = document.getElementById('search-input').value.trim();
    searchQuery = q;
    const box = document.getElementById('search-results');
    if (!q) { box.innerHTML = '<p class="muted">Type a token name, symbol or contract address first.</p>'; return; }
    box.innerHTML = '<p class="muted">Searching Solana pools…</p>';
    try {
      const hits = await searchPools(q);
      setBadge();
      box.innerHTML = hits.length ? hits.map((r) => `
        <a class="search-hit" href="${tokenLink(r)}">
          <span><strong>${esc(r.token.name || r.token.symbol || 'Unknown')}</strong> <span class="mono" style="color:var(--burnt)">${esc(r.token.symbol || '')}</span>
          <span class="muted"> · ${esc(r.dexName)} · liq ${fmtUsd(num(r.pool.attributes.reserve_in_usd))} · vol ${fmtUsd(num(r.pool.attributes.volume_usd?.h24))}</span></span>
          <span class="mono muted">audit →</span>
        </a>`).join('')
        : `<p class="muted">No Solana pools found for “${esc(q)}”. Check the contract address, or try the symbol alone.</p>`;
    } catch (e) {
      box.innerHTML = `<p class="muted">Search failed: ${esc(e.message)}</p>`;
    }
  });
}

function tokenCard(row, result) {
  const a = row.pool.attributes;
  const tone = result.verdict.tone;
  const chg = num(a.price_change_percentage?.h24);
  const inCompare = compareSet.has(a.address);
  return `
  <article class="token-card">
    <a class="token-main" href="${tokenLink(row)}" aria-label="Open audit report for ${esc(row.token.name || row.token.symbol || 'token')}">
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
    </a>
    <div class="card-actions">
      <button class="compare-btn ${inCompare ? 'on' : ''}" data-compare="${esc(a.address)}" aria-pressed="${inCompare}">${inCompare ? '✓ Comparing' : '+ Compare'}</button>
      <span class="vol-liq">VOL/LIQ ${result.factors.volLiq.raw.ratio.toFixed(2)}×</span>
    </div>
  </article>`;
}

/* ---------------- Token report ---------------- */
async function viewReport(tokenAddress, poolAddress) {
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.remove('active'));
  app.innerHTML = `<section class="hero" style="padding-bottom:0">
      <p class="kicker">Token report</p>
      <div class="skel" style="height:56px;max-width:520px;margin-bottom:16px"></div>
      <div class="skel" style="height:20px;max-width:640px"></div>
      <p class="loading-note">Auditing pool — holders, trust flags, 48h OHLCV and the trades tape…</p>
    </section>`;
  let data;
  try {
    data = await loadReport(tokenAddress, poolAddress);
  } catch (e) {
    setBadge();
    errorView('Token not found', e, '#/');
    return;
  }
  setBadge();
  const { row, ohlcv, trades } = data;
  const result = scoreOf(row);
  const a = row.pool.attributes;
  const info = row.info;
  const tone = result.verdict.tone;
  const m = extractMetrics(row, result);
  const contribs = contributions(result);
  const tape = tapeStats(trades);
  const oh = ohlcvStats(ohlcv);
  const reportAt = new Date();

  const dist = info?.holders?.distribution_percentage;
  const donutParts = dist ? [
    { label: 'Top 10 wallets', value: num(dist.top_10) },
    { label: 'Wallets 11–20', value: num(dist['11_20'] ?? dist['11_30']) },
    { label: 'Wallets 21–40', value: num(dist['21_40'] ?? dist['31_50']) },
    { label: 'Everyone else', value: num(dist.rest) },
  ] : null;
  const donutColors = ['#b91c1c', '#d97706', '#65a30d', '#0f766e'];

  const walletCounts = new Map();
  for (const t of trades) {
    const w = t.attributes.tx_from_address;
    walletCounts.set(w, (walletCounts.get(w) || 0) + 1);
  }

  app.innerHTML = `
  <p style="padding-top:26px"><a class="backlink" href="#/">← RADAR</a></p>
  <section class="report-hero">
    <div>
      <p class="kicker">${esc(row.narrative)} · ${esc(row.dexName)} · ${ageLabel(a.pool_created_at)}</p>
      <h1>${esc(row.token.name || 'Unknown token')} <span class="mono" style="font-size:.42em;color:var(--burnt)">${esc(row.token.symbol || '')}</span></h1>
      <p class="verdict-line"><strong style="color:${toneColor(tone)}">${result.verdict.label}.</strong> ${esc(result.insight)}</p>
      ${sampleNote()}
      <dl class="nums" style="max-width:460px;margin-top:20px">
        <dt>Price</dt><dd>${fmtPrice(num(a.base_token_price_usd))}</dd>
        <dt>24h volume</dt><dd>${fmtUsd(m.vol24)}</dd>
        <dt>Liquidity</dt><dd>${fmtUsd(m.reserve)}</dd>
        <dt>FDV</dt><dd>${fmtUsd(m.fdv)}</dd>
        <dt>Trades 24h</dt><dd>${fmtInt(m.trades)}</dd>
        <dt>Unique traders</dt><dd>${fmtInt(m.traders)}</dd>
        <dt>Volume ÷ liquidity</dt><dd>${m.ratio.toFixed(2)}×</dd>
      </dl>
      <p class="addr">Token ${esc(row.tokenAddress)}<br>Pool ${esc(a.address)}</p>
      <div class="share-row">
        <button class="btn" id="copy-link">Copy report link</button>
        <button class="btn ghost" id="copy-summary">Copy audit summary</button>
        <button class="btn ghost" id="download-json">Download JSON</button>
        <a class="btn ghost" href="#/methodology">How the score works</a>
      </div>
      <p class="attrib-line">Data by CoinGecko API · audited ${timeLabel(reportAt)} local ${sourceNote() ? `· ${esc(sourceNote())}` : ''}</p>
    </div>
    <div class="gauge-card">
      ${gaugeSvg(result.score, tone)}
      <span class="band-chip" style="color:${toneColor(tone)}">${result.verdict.band}</span>
      <p class="muted" style="font-size:13.5px;margin:14px 0 0">Score coverage: ${result.coverage}% of factor weight backed by data fields.${result.coverage < 100 ? ' Missing factors are excluded, never guessed.' : ''}</p>
      <div id="peer-slot"><p class="muted" style="font-size:13.5px;margin:10px 0 0">Placing this pool against today's radar…</p></div>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>The audit, factor by factor</h2>
      <p class="sub">Every sub-score shows its raw inputs and how many points it added to the final score. Disagree with a weight? The formula is public.</p></div>
    ${FACTORS.map((f) => {
      const fac = result.factors[f.key];
      const ftone = toneForScore(fac.score);
      const pts = contribs.find((c) => c.key === f.key)?.points;
      return `<article class="factor">
        <div class="factor-head">
          <h3>${f.label} <span class="factor-weight">weight ${f.weight}%</span></h3>
          <span class="factor-score" style="color:${toneColor(ftone)}">${fac.score == null ? 'n/a' : Math.round(fac.score)}${pts != null ? ` <small>+${pts.toFixed(1)} pts</small>` : ''}</span>
        </div>
        <div class="factor-bar"><div class="factor-fill" style="width:${fac.score ?? 0}%;background:${toneColor(ftone)}"></div></div>
        <p>${esc(fac.explain)}</p>
      </article>`;
    }).join('')}
    <p class="attrib-line">Data by CoinGecko API · pool, transactions, holder distribution, GT Score and authority flags · points sum to the Mirage Score</p>
  </section>

  <section class="section">
    <div class="grid2">
      <article class="card">
        <h3>Could you actually exit?</h3>
        <p class="sub">Estimated proceeds if you sold into this pool right now (constant-product approximation, half the reserve on the quote side). The headline price is only real for size the pool can absorb.</p>
        <div class="exit-presets" role="group" aria-label="Sell size presets">
          ${[100, 500, 1000, 5000, 10000, 50000].map((v) =>
            `<button class="chip ${v === 1000 ? 'on' : ''}" data-exit="${v}">${fmtUsd(v)}</button>`).join('')}
        </div>
        <label class="flabel" for="exit-slider" style="font-family:var(--mono);font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--faint)">Sell size</label>
        <input class="exit-slider" id="exit-slider" type="range" min="1" max="100" value="60" aria-label="Sell size in USD, logarithmic">
        <div class="exit-out" id="exit-out"></div>
        <p class="exit-note" id="exit-note"></p>
        <p class="attrib-line">Estimate from CoinGecko reserve data · ignores fees and other pools · not financial advice</p>
      </article>
      <article class="card">
        <h3>Who holds the supply?</h3>
        <p class="sub">${info?.holders?.count ? `${fmtInt(info.holders.count)} holders on record.` : 'Holder data unavailable.'} Concentration is exit risk: few wallets can end the story.</p>
        ${donutParts ? `<div class="donut-wrap">${donutSvg(donutParts)}
          <ul class="legend">${donutParts.map((p, i) => `<li><i style="background:${donutColors[i]}"></i>${p.label} — <strong>${p.value.toFixed(1)}%</strong></li>`).join('')}</ul></div>`
        : '<p class="muted">No distribution data returned for this token.</p>'}
        <div class="badges">
          ${info ? `
            <span class="badge ${info.mint_authority === 'yes' ? 'warn' : 'ok'}">Mint authority: ${esc(info.mint_authority ?? 'unknown')}</span>
            <span class="badge ${info.freeze_authority === 'yes' ? 'warn' : 'ok'}">Freeze authority: ${esc(info.freeze_authority ?? 'unknown')}</span>
            <span class="badge">GT Score: ${typeof info.gt_score === 'number' ? info.gt_score.toFixed(0) : '—'}/100</span>
            ${info.developer_holding_percentage != null ? `<span class="badge ${num(info.developer_holding_percentage) > 10 ? 'warn' : ''}">Developer holds ${num(info.developer_holding_percentage).toFixed(1)}%</span>` : ''}
            ${info.is_honeypot === true ? '<span class="badge warn">Honeypot flag: yes</span>' : ''}
          ` : '<span class="badge">Trust metadata unavailable</span>'}
        </div>
        <p class="attrib-line">Data by CoinGecko API · token info endpoint</p>
      </article>
    </div>
  </section>

  <section class="section">
    <div class="grid2">
      <article class="card">
        <h3>Price &amp; volume, last 48 hours</h3>
        <p class="sub">Hourly OHLCV for this pool. Mirage volume often prints tall bars on a flat, thin book.</p>
        ${ohlcvSvg(ohlcv)}
        ${oh ? `<div class="mini-stats">
          <div class="mini-stat"><div class="v" style="color:${oh.changePct >= 0 ? 'var(--teal)' : 'var(--red)'}">${oh.changePct >= 0 ? '+' : ''}${oh.changePct.toFixed(1)}%</div><div class="l">${oh.hours}h price change</div></div>
          <div class="mini-stat"><div class="v">${oh.rangePct != null ? `${oh.rangePct.toFixed(0)}%` : '—'}</div><div class="l">High–low range</div></div>
          <div class="mini-stat"><div class="v">${fmtUsd(oh.totalVol)}</div><div class="l">${oh.hours}h volume</div></div>
          <div class="mini-stat"><div class="v">${oh.peakHourShare.toFixed(0)}%</div><div class="l">In the peak hour</div></div>
        </div>` : ''}
        <p class="attrib-line">Data by CoinGecko API · pool OHLCV endpoint</p>
      </article>
      <article class="card">
        <h3>Trades tape fingerprints</h3>
        <p class="sub">${tape.count ? `${tape.repeatWallets} of ${tape.wallets} wallets in the latest tape traded more than once, accounting for ${tape.repeatVolShare.toFixed(0)}% of tape volume. Loops leave fingerprints.` : 'No recent trades returned for this pool.'}</p>
        ${tape.count ? `<div class="mini-stats">
          <div class="mini-stat"><div class="v">${tape.buyVolShare.toFixed(0)}%</div><div class="l">Buy share of tape $</div></div>
          <div class="mini-stat"><div class="v">${fmtUsd(tape.medianSize)}</div><div class="l">Median trade</div></div>
          <div class="mini-stat"><div class="v">${fmtUsd(tape.largest)}</div><div class="l">Largest trade</div></div>
          <div class="mini-stat"><div class="v">${tape.count}</div><div class="l">Trades in tape</div></div>
        </div>` : ''}
        <p class="attrib-line">Data by CoinGecko API · pool trades endpoint</p>
      </article>
    </div>
  </section>

  ${trades.length ? `<section class="section">
    <div class="section-head"><h2>Recent trades tape</h2>
      <p class="sub">Repeat wallets are marked. One wallet on both sides, over and over, is the mirage machine at work.</p></div>
    <div class="card" style="overflow-x:auto"><table class="tape">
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
      <p class="attrib-line">Data by CoinGecko API · pool trades endpoint</p></div>
  </section>` : ''}`;

  wireReport(row, result, m, contribs, tape, oh);
  window.scrollTo({ top: 0 });
  fillPeerContext(row, result, m);
}

// Peer context: where does this pool sit in today's radar? Uses the cached
// radar when the judge arrived from it; otherwise fetches it in the
// background (edge-cached) without blocking the report.
async function fillPeerContext(row, result, m) {
  const slot = document.getElementById('peer-slot');
  if (!slot || result.score == null) { if (slot) slot.innerHTML = ''; return; }
  let peers = null;
  try { peers = JSON.parse(sessionStorage.getItem('mirage-radar-v1') || 'null'); } catch { /* ignore */ }
  if (!peers?.length) {
    try {
      const rows = await loadRadar();
      radarRows = rows.map((r) => ({ row: r, result: scoreOf(r) }));
      fetchedAt = new Date();
      cachePeerContext();
      peers = radarRows.map(({ row: r, result: res }) => ({ pool: r.pool.attributes.address, ...extractMetrics(r, res) }));
    } catch { /* peer context is enrichment, never fatal */ }
  }
  const el = document.getElementById('peer-slot');
  if (!el) return; // navigated away
  if (!peers?.length) { el.innerHTML = ''; return; }
  const pct = percentileRank(result.score, peers.map((p) => p.score));
  const medScore = median(peers.map((p) => p.score));
  const medRatio = median(peers.map((p) => p.ratio));
  el.innerHTML = `<p style="font-size:14px;margin:12px 0 0;border-top:1px solid var(--line);padding-top:12px">
    More mirage than <strong>${pct}%</strong> of today's ${peers.length} audited pools
    (radar median score ${medScore}, median vol/liq ${medRatio != null ? `${medRatio.toFixed(2)}×` : '—'} vs this pool's ${m.ratio.toFixed(2)}×).
  </p>`;
}

function wireReport(row, result, m, contribs, tape, oh) {
  const flash = (btn, text) => {
    const old = btn.textContent;
    btn.textContent = text;
    setTimeout(() => { btn.textContent = old; }, 2200);
  };
  document.getElementById('copy-link')?.addEventListener('click', async (ev) => {
    try { await navigator.clipboard.writeText(location.href); flash(ev.target, 'Link copied ✓'); }
    catch { ev.target.textContent = location.href; }
  });
  const summary = [
    `MIRAGE audit — ${row.token.name || 'Unknown'} (${row.token.symbol || ''}) on ${row.dexName}`,
    `Mirage Score ${result.score ?? '—'}/100 · ${result.verdict.band} · coverage ${result.coverage}%`,
    result.insight,
    `24h volume ${fmtUsd(m.vol24)} · liquidity ${fmtUsd(m.reserve)} · vol/liq ${m.ratio.toFixed(2)}× · ${fmtInt(m.trades)} trades / ${fmtInt(m.traders)} traders`,
    m.top10 != null ? `Top-10 holders ${m.top10.toFixed(1)}% · $1,000 sell impact ≈${m.impact1k.toFixed(1)}%` : `$1,000 sell impact ≈${m.impact1k.toFixed(1)}%`,
    `Report: ${location.href}`,
    'Data by CoinGecko API · Heuristic audit, not financial advice.',
  ].join('\n');
  document.getElementById('copy-summary')?.addEventListener('click', async (ev) => {
    try { await navigator.clipboard.writeText(summary); flash(ev.target, 'Summary copied ✓'); }
    catch { flash(ev.target, 'Copy blocked by browser'); }
  });
  document.getElementById('download-json')?.addEventListener('click', () => {
    const payload = {
      tool: 'MIRAGE — Is that volume real?',
      generatedAt: new Date().toISOString(),
      mode: getMode(), source: getSource(),
      token: { name: row.token.name, symbol: row.token.symbol, address: row.tokenAddress },
      pool: { address: row.pool.attributes.address, dex: row.dexName, narrative: row.narrative },
      mirageScore: result.score, verdict: result.verdict.band, coveragePct: result.coverage,
      insight: result.insight,
      metrics: m,
      factors: contribs.map((c) => ({
        ...c, explain: result.factors[c.key].explain, raw: result.factors[c.key].raw,
      })),
      tape, ohlcv48h: oh,
      attribution: 'Data by CoinGecko API',
      disclaimer: 'Heuristic audit, not proof of manipulation and not financial advice.',
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const aEl = document.createElement('a');
    aEl.href = url;
    aEl.download = `mirage-${(row.token.symbol || 'token').toLowerCase()}-audit.json`;
    aEl.click();
    URL.revokeObjectURL(url);
  });

  // Exit simulator: log-scale slider $10–$100k + presets.
  const slider = document.getElementById('exit-slider');
  const out = document.getElementById('exit-out');
  const note = document.getElementById('exit-note');
  const renderExit = (sell) => {
    const q = exitQuote(m.reserve, sell);
    out.innerHTML = `
      <div class="mini-stat"><div class="v">${fmtUsd(q.sellUsd)}</div><div class="l">You try to sell</div></div>
      <div class="mini-stat"><div class="v" style="color:${q.impactPct >= 10 ? 'var(--red)' : q.impactPct >= 3 ? 'var(--amber)' : 'var(--teal)'}">${fmtUsd(q.proceeds)}</div><div class="l">Estimated proceeds</div></div>
      <div class="mini-stat"><div class="v">${fmtUsd(q.haircut)}</div><div class="l">Lost to price impact</div></div>
      <div class="mini-stat"><div class="v">${q.impactPct.toFixed(1)}%</div><div class="l">Price impact</div></div>`;
    note.textContent = q.impactPct >= 25
      ? 'That exit is mostly mirage: the pool cannot absorb this size anywhere near the headline price.'
      : q.impactPct >= 10
        ? 'Heavy slippage — a large slice of the paper value evaporates on the way out.'
        : q.impactPct >= 3
          ? 'Noticeable slippage. Splitting the exit or waiting for deeper liquidity would matter.'
          : 'This size exits cleanly against the current reserve — one witness that agrees with the price.';
    app.querySelectorAll('[data-exit]').forEach((b) =>
      b.classList.toggle('on', Number(b.dataset.exit) === Math.round(sell)));
  };
  const sliderToUsd = (v) => Math.round(10 ** (1 + (v / 100) * 4)); // $10 → $100k
  slider?.addEventListener('input', () => renderExit(sliderToUsd(Number(slider.value))));
  app.querySelectorAll('[data-exit]').forEach((b) => b.addEventListener('click', () => {
    const v = Number(b.dataset.exit);
    if (slider) slider.value = String(Math.round(((Math.log10(v) - 1) / 4) * 100));
    renderExit(v);
  }));
  renderExit(1000);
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
    <p class="hero-lede">The Mirage Score is only useful if you can check it. This page publishes the exact formula, the exact endpoints, a worked example, and the honest limitations.</p>
    ${sampleNote()}
  </section>
  <article class="prose">
    <h2>The thesis</h2>
    <p>Solana's long tail — thousands of tokens outside the top 100 — is ranked everywhere by 24h volume. But volume is the easiest number to fake: churn a thin pool, loop a handful of wallets, and a dead token looks alive. MIRAGE asks a different question: <strong>does the volume agree with the liquidity, the traders and the holders?</strong> When those witnesses disagree, you are probably looking at a mirage.</p>

    <h2>The score</h2>
    <p>Six factors, each scored 0–100 (higher = more mirage), combined as a weighted mean. If a factor's data is missing, it is excluded and the remaining weights renormalize — the report shows the coverage percentage. Nothing is imputed. Each factor card also shows the <strong>points it contributed</strong> to the final score; the points sum back to the score, so you can see exactly where a verdict came from.</p>
    <div class="formula">Mirage Score = Σ(factor score × weight) / Σ(weights with data)</div>
    <div class="spec-scroll"><table class="spec">
      <thead><tr><th>Factor</th><th>Weight</th><th>What it measures</th><th>CoinGecko fields</th></tr></thead>
      <tbody>
        <tr><td>Volume vs. liquidity</td><td>25%</td><td>24h volume ÷ liquidity reserve, log-scaled. Healthy pools turn over a fraction of their reserve daily; multiples imply churn.</td><td><code>volume_usd.h24</code>, <code>reserve_in_usd</code></td></tr>
        <tr><td>Trader loop</td><td>20%</td><td>Trades per unique trader in 24h. Wash loops inflate trade count without new wallets.</td><td><code>transactions.h24</code> buys/sells vs buyers/sellers</td></tr>
        <tr><td>Holder concentration</td><td>15%</td><td>Share of supply in the top 10 wallets, plus a penalty when the developer wallet holds &gt;5%.</td><td><code>holders.distribution_percentage</code>, <code>developer_holding_percentage</code></td></tr>
        <tr><td>Exit depth</td><td>15%</td><td>Reserve size, log-scaled, with the estimated price impact of a $1,000 sell shown in the report.</td><td><code>reserve_in_usd</code></td></tr>
        <tr><td>Trust signals</td><td>15%</td><td>GeckoTerminal GT Score inverted, plus penalties for active mint/freeze authority or a honeypot flag.</td><td><code>gt_score</code>, <code>mint_authority</code>, <code>freeze_authority</code>, <code>is_honeypot</code></td></tr>
        <tr><td>Pool age</td><td>10%</td><td>Younger pools have no track record; log-scaled from hours to a year.</td><td><code>pool_created_at</code></td></tr>
      </tbody>
    </table></div>
    <h3>Verdict bands</h3>
    <div class="spec-scroll"><table class="spec">
      <thead><tr><th>Score</th><th>Band</th><th>Reading</th></tr></thead>
      <tbody>
        <tr><td>0–24</td><td>SOLID</td><td>Volume, traders and liquidity tell a consistent story.</td></tr>
        <tr><td>25–44</td><td>MOSTLY REAL</td><td>Some stretch, nothing structural.</td></tr>
        <tr><td>45–64</td><td>HAZY</td><td>Verify before trusting the volume.</td></tr>
        <tr><td>65–84</td><td>MIRAGE RISK</td><td>Multiple witnesses disagree with the headline volume.</td></tr>
        <tr><td>85–100</td><td>PURE MIRAGE</td><td>The activity is almost certainly manufactured or exit-proof.</td></tr>
      </tbody>
    </table></div>

    <h2>A worked example</h2>
    <p>Imagine a pool with $500K of 24h volume on a $100K reserve (5× churn → factor ≈ 78), 1,000 trades from 500 traders (2.0 each → ≈ 40), top-10 holders at 30% (≈ 45), a $100K reserve (exit depth ≈ 54), GT Score 40 with authorities renounced (≈ 47) and a 30-day age (≈ 28). Weighted: (78·25 + 40·20 + 45·15 + 54·15 + 47·15 + 28·10) / 100 ≈ <strong>52 — HAZY</strong>. The volume witness is shouting; the others are merely uneasy. That disagreement is the product.</p>

    <h2>Comparisons, peer context &amp; the exit simulator</h2>
    <p><strong>Side by side:</strong> pick up to three pools on the radar to cross-examine the same metrics and factor sub-scores in one table. <strong>Peer context:</strong> each report states what share of today's radar the pool out-mirages, against the radar medians. <strong>Exit simulator:</strong> estimated proceeds for a sell of size S into a constant-product pool with quote-side reserve Q are Q·S/(Q+S); impact is S/(Q+S). It ignores fees, other pools and price movement during the trade — an approximation, labelled as one.</p>

    <h2>Which tokens are “long tail” here?</h2>
    <p>The radar merges CoinGecko's trending and new Solana pools, then keeps pools with FDV under $100M and a non-stable base token — a practical proxy for “outside the top 100” using onchain fields. Any Solana token can also be audited directly through search, whatever its size.</p>

    <h2>Endpoints used (Demo plan)</h2>
    <div class="spec-scroll"><table class="spec">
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
    </table></div>
    <p>All calls go through a same-origin serverless proxy that holds the API key server-side, allowlists only these endpoints, and caches responses for five minutes, respecting Demo limits (100 calls/min, 10,000 credits/month). The key never reaches the browser or the repository. The client adds a 12-second timeout, bounded retries with backoff on HTTP 429/5xx (honouring <code>Retry-After</code>), and at most six token-info calls in flight. If no CoinGecko key is connected, the proxy falls back to the public GeckoTerminal API — CoinGecko's onchain product, same response shape — and the header badge declares it. Only if the proxy is unreachable entirely does the site show clearly-labelled sample tokens.</p>

    <h2>Limitations, honestly</h2>
    <ul>
      <li><strong>Heuristic, not proof.</strong> A high score means the witnesses disagree; it does not prove wash trading or intent. Legitimate market making can look loopy.</li>
      <li><strong>One pool at a time.</strong> The score audits the token's main pool shown; liquidity split across many pools can distort ratios.</li>
      <li><strong>Holder data is beta</strong> in the API and can lag; distribution includes CEX and treasury wallets.</li>
      <li><strong>Unique traders ≠ unique humans.</strong> Sybil wallets make loops look broader than they are, so the trader-loop factor is a floor, not a ceiling.</li>
      <li><strong>Exit estimates are approximations</strong> (constant-product, single pool, no fees). Real fills vary.</li>
      <li><strong>Sample mode is invented.</strong> When the proxy is unreachable, the site runs on clearly-labelled sample tokens with the exact API shape. Sample scores demonstrate the method, not real tokens.</li>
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
