// Hand-rolled SVG charts — no chart library, no template look.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export { esc };

export function toneColor(tone) {
  // Desert-broadsheet palette: deep, print-safe tones that stay legible
  // on ivory paper (deliberately unlike the dark-terminal sibling apps).
  return {
    solid: '#0f766e', real: '#4d7c0f', hazy: '#b45309',
    risk: '#c2410c', mirage: '#b91c1c', unknown: '#78716c',
  }[tone] || '#78716c';
}

// Semicircular score gauge with tick marks and band arc.
export function gaugeSvg(score, tone, size = 260) {
  const cx = size / 2, cy = size / 2 + 18, r = size / 2 - 26;
  const pt = (frac, rad = r) => {
    const a = Math.PI * (1 - frac);
    return [cx + rad * Math.cos(a), cy - rad * Math.sin(a)];
  };
  const arc = (f0, f1, color, w) => {
    const [x0, y0] = pt(f0), [x1, y1] = pt(f1);
    return `<path d="M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
  };
  const bands = [[0, .25, '#0f766e'], [.25, .45, '#65a30d'], [.45, .65, '#d97706'], [.65, .85, '#ea580c'], [.85, 1, '#dc2626']];
  let ticks = '';
  for (let i = 0; i <= 10; i++) {
    const [x0, y0] = pt(i / 10, r - 16), [x1, y1] = pt(i / 10, r - 23);
    ticks += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="#d6c9ae" stroke-width="1.5"/>`;
  }
  const frac = score == null ? 0 : score / 100;
  const [nx, ny] = pt(frac, r - 34);
  return `<svg viewBox="0 0 ${size} ${size * 0.72}" class="gauge" role="img" aria-label="Mirage Score ${score ?? 'unknown'} of 100">
    ${bands.map(([f0, f1, c]) => arc(f0 + 0.004, f1 - 0.004, c, 13)).join('')}
    ${ticks}
    <line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="${toneColor(tone)}" stroke-width="3.5" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${cy}" r="7" fill="#fffdf7" stroke="${toneColor(tone)}" stroke-width="3"/>
    <text x="${cx}" y="${cy - 34}" text-anchor="middle" class="gauge-num" fill="${toneColor(tone)}">${score ?? '—'}</text>
    <text x="${cx}" y="${cy - 12}" text-anchor="middle" class="gauge-cap">MIRAGE SCORE</text>
  </svg>`;
}

// OHLCV candlestick + volume chart. list: [[ts,o,h,l,c,v], ...] ascending.
export function ohlcvSvg(list, w = 760, h = 300) {
  if (!list?.length) return '<p class="muted">No OHLCV data returned for this pool.</p>';
  list = [...list].sort((a, b) => a[0] - b[0]); // API is newest-first
  const padL = 8, padR = 64, padT = 14, volH = 52, padB = 22;
  const iw = w - padL - padR, ih = h - padT - padB - volH;
  const lo = Math.min(...list.map((d) => d[3])), hi = Math.max(...list.map((d) => d[2]));
  const span = hi - lo || hi * 0.01 || 1;
  const y = (v) => padT + ih - ((v - lo) / span) * ih;
  const step = iw / list.length;
  const bw = Math.max(2, step * 0.62);
  const vmax = Math.max(...list.map((d) => d[5])) || 1;
  let grid = '', candles = '', vols = '';
  for (let i = 0; i <= 4; i++) {
    const v = lo + (span * i) / 4, yy = y(v);
    grid += `<line x1="${padL}" y1="${yy}" x2="${padL + iw}" y2="${yy}" stroke="#e7dcc3" stroke-width="1"/>
      <text x="${padL + iw + 8}" y="${yy + 4}" class="chart-axis">${fmtAxis(v)}</text>`;
  }
  list.forEach((d, i) => {
    const [, o, hh, ll, c, v] = d;
    const x = padL + i * step + step / 2;
    const up = c >= o;
    const col = up ? '#0f766e' : '#b91c1c';
    candles += `<line x1="${x}" y1="${y(hh)}" x2="${x}" y2="${y(ll)}" stroke="${col}" stroke-width="1.4"/>
      <rect x="${x - bw / 2}" y="${y(Math.max(o, c))}" width="${bw}" height="${Math.max(1.6, Math.abs(y(o) - y(c)))}" fill="${col}" rx="1"/>`;
    const vh = (v / vmax) * (volH - 8);
    vols += `<rect x="${x - bw / 2}" y="${padT + ih + volH - vh}" width="${bw}" height="${vh}" fill="${col}" opacity="0.45" rx="1"/>`;
  });
  const t0 = new Date(list[0][0] * 1000), t1 = new Date(list[list.length - 1][0] * 1000);
  const fmtT = (d) => d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  return `<svg viewBox="0 0 ${w} ${h}" class="ohlcv" role="img" aria-label="Hourly OHLCV chart, last 48 hours">
    ${grid}${candles}${vols}
    <text x="${padL}" y="${h - 6}" class="chart-axis">${fmtT(t0)}</text>
    <text x="${padL + iw}" y="${h - 6}" text-anchor="end" class="chart-axis">${fmtT(t1)} · hourly</text>
  </svg>`;
}
function fmtAxis(v) {
  if (v >= 1) return `$${v.toFixed(3)}`;
  if (v >= 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toPrecision(2)}`;
}

// Holder distribution donut.
export function donutSvg(parts, size = 168) {
  const colors = ['#b91c1c', '#d97706', '#65a30d', '#0f766e'];
  const cx = size / 2, cy = size / 2, r = size / 2 - 14, wdt = 22;
  let acc = -Math.PI / 2, paths = '';
  parts.forEach((p, i) => {
    const frac = Math.max(0, p.value) / 100;
    if (frac <= 0) return;
    const a1 = acc + frac * Math.PI * 2;
    const large = frac > 0.5 ? 1 : 0;
    const x0 = cx + r * Math.cos(acc), y0 = cy + r * Math.sin(acc);
    const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
    paths += `<path d="M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="${wdt}"><title>${esc(p.label)}: ${p.value.toFixed(1)}%</title></path>`;
    acc = a1;
  });
  return `<svg viewBox="0 0 ${size} ${size}" class="donut" role="img" aria-label="Holder distribution">${paths}</svg>`;
}

// Tiny inline sparkline from closes.
export function sparkSvg(closes, w = 120, h = 34) {
  if (!closes || closes.length < 2) return '';
  const lo = Math.min(...closes), hi = Math.max(...closes), span = hi - lo || 1;
  const pts = closes.map((c, i) => `${(i / (closes.length - 1)) * w},${h - 3 - ((c - lo) / span) * (h - 6)}`).join(' ');
  const up = closes[closes.length - 1] >= closes[0];
  return `<svg viewBox="0 0 ${w} ${h}" class="spark" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${up ? '#0f766e' : '#b91c1c'}" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}
