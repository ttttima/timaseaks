// Canvas and SVG charts, no libraries. Colors follow the ink ramp in css/styles.css.

const C = {
  accent: '#d4d4d4',
  text2: '#a3a3a3',
  muted: '#808080',
  line: 'rgba(255,255,255,0.08)',
  pos: '#4cc38a',
  neg: '#e5484d',
  bg: '#171717',
  mono: '12px "IBM Plex Mono", ui-monospace, Consolas, monospace',
};

function setupCanvas(canvas, cssHeight) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  canvas.style.height = cssHeight + 'px';
  canvas.width = w * dpr;
  canvas.height = cssHeight * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  return { ctx, w, h: cssHeight };
}

// One price format everywhere: thousands separators, two decimals; small coins keep four significant digits.
function fmtPrice(p) {
  if (p >= 1) return p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return p.toPrecision(4);
}
function fmtAxis(p) {
  if (p >= 1000) return p.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (p >= 1) return p.toFixed(2);
  return p.toPrecision(3);
}

function strokeSeries(ctx, vals, x, y) {
  ctx.beginPath();
  let started = false;
  vals.forEach((v, i) => {
    if (v == null) return;
    if (!started) { ctx.moveTo(x(i), y(v)); started = true; } else ctx.lineTo(x(i), y(v));
  });
  ctx.stroke();
}

// The signature: a small crosshair that marks a plotted position.
function drawCrosshair(ctx, cx, cy, color) {
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 10, cy); ctx.lineTo(cx - 7, cy);
  ctx.moveTo(cx + 7, cy); ctx.lineTo(cx + 10, cy);
  ctx.moveTo(cx, cy - 10); ctx.lineTo(cx, cy - 7);
  ctx.moveTo(cx, cy + 7); ctx.lineTo(cx, cy + 10);
  ctx.stroke();
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// series: { closes, dates }; ind: { sma20, sma50 } aligned with closes, or null to draw price only.
// fmtLabel formats the x-axis labels; dates are 'YYYY-MM-DD' for daily data, ISO timestamps for intraday.
function drawPriceChart(canvas, history, ind, fmtLabel, height = 320) {
  const { ctx, w, h } = setupCanvas(canvas, height);
  const { closes, dates } = history;
  const pad = { l: 0, r: 72, t: 12, b: 28 };
  const all = ind ? closes.concat(ind.sma20.filter(Boolean), ind.sma50.filter(Boolean)) : closes;
  let min = Math.min(...all), max = Math.max(...all);
  const span = max - min || 1; min -= span * 0.04; max += span * 0.04;
  const x = i => pad.l + (i / (closes.length - 1)) * (w - pad.l - pad.r - 12);
  const y = v => pad.t + (1 - (v - min) / (max - min)) * (h - pad.t - pad.b);

  // grid and axis labels
  ctx.font = C.mono; ctx.lineWidth = 1;
  const lastY = y(closes.at(-1));
  for (let k = 0; k <= 4; k++) {
    const v = min + ((max - min) * k) / 4, yy = Math.round(y(v)) + 0.5;
    ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(w - pad.r, yy); ctx.stroke();
    if (Math.abs(yy - lastY) < 16) continue; // the last-price tag owns this spot
    ctx.fillStyle = C.muted; ctx.textAlign = 'right'; ctx.fillText(fmtAxis(v), w, yy + 4);
  }
  const fmt = fmtLabel || (s => new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
  ctx.fillStyle = C.muted;
  [0, Math.floor(closes.length / 2), closes.length - 1].forEach((i, k) => {
    ctx.textAlign = k === 0 ? 'left' : k === 1 ? 'center' : 'right';
    ctx.fillText(fmt(dates[i]), x(i), h - 8);
  });

  // averages in neutral steps
  if (ind) {
    ctx.lineWidth = 1.25; ctx.strokeStyle = '#5c5c5c'; ctx.setLineDash([4, 4]);
    strokeSeries(ctx, ind.sma50, x, y);
    ctx.setLineDash([]); ctx.strokeStyle = C.muted;
    strokeSeries(ctx, ind.sma20, x, y);
  }

  // price: the one accented series, with a faint fill
  const grad = ctx.createLinearGradient(0, pad.t, 0, h - pad.b);
  grad.addColorStop(0, 'rgba(212,212,212,0.14)');
  grad.addColorStop(1, 'rgba(212,212,212,0)');
  ctx.beginPath();
  closes.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
  ctx.lineTo(x(closes.length - 1), h - pad.b); ctx.lineTo(x(0), h - pad.b); ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  ctx.lineWidth = 1.75; ctx.lineJoin = 'round'; ctx.strokeStyle = C.accent;
  strokeSeries(ctx, closes, x, y);

  // last price: guide line, crosshair and value tag on the axis
  const lx = x(closes.length - 1), ly = y(closes.at(-1));
  ctx.strokeStyle = 'rgba(212,212,212,0.35)'; ctx.setLineDash([2, 3]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(lx + 12, ly); ctx.lineTo(w - pad.r + 4, ly); ctx.stroke(); ctx.setLineDash([]);
  drawCrosshair(ctx, lx, ly, C.accent);
  ctx.fillStyle = C.bg; ctx.fillRect(w - pad.r + 4, ly - 10, pad.r - 4, 20);
  ctx.fillStyle = C.accent; ctx.textAlign = 'right'; ctx.fillText(fmtAxis(closes.at(-1)), w, ly + 4);
  ctx.textAlign = 'left';
  return { x, y, n: closes.length, w, h, pad };
}

function drawRsiChart(canvas, rsiVals) {
  const { ctx, w, h } = setupCanvas(canvas, 88);
  const pad = { l: 0, r: 72, t: 8, b: 8 };
  const x = i => pad.l + (i / (rsiVals.length - 1)) * (w - pad.l - pad.r - 12);
  const y = v => pad.t + (1 - v / 100) * (h - pad.t - pad.b);

  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  ctx.fillRect(pad.l, y(70), w - pad.l - pad.r, y(30) - y(70));
  ctx.font = C.mono;
  [30, 70].forEach(v => {
    const yy = Math.round(y(v)) + 0.5;
    ctx.strokeStyle = C.line; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(w - pad.r, yy); ctx.stroke();
    ctx.fillStyle = C.muted; ctx.textAlign = 'right'; ctx.fillText(v, w, yy + 4);
  });
  ctx.textAlign = 'left';
  ctx.strokeStyle = C.text2; ctx.lineWidth = 1.25;
  strokeSeries(ctx, rsiVals, x, y);
}

// Score scale from −100 to +100 with the Sell / Hold / Buy thresholds, read like an instrument.
function scaleSvg(score) {
  const W = 1000, axisY = 20, pos = v => ((v + 100) / 200) * W;
  const ticks = [];
  for (let v = -100; v <= 100; v += 5) {
    const major = v % 25 === 0;
    ticks.push(`<line x1="${pos(v)}" x2="${pos(v)}" y1="${axisY}" y2="${axisY + (major ? 10 : 5)}"
      stroke="${major ? C.text2 : C.muted}" stroke-opacity="${major ? 0.7 : 0.45}" stroke-width="1" vector-effect="non-scaling-stroke"/>`);
  }
  const zone = (from, to, color) =>
    `<rect x="${pos(from)}" y="${axisY - 3}" width="${pos(to) - pos(from)}" height="3" fill="${color}" opacity="0.7"/>`;
  const mx = pos(score);
  return `
  <svg viewBox="0 0 ${W} 56" preserveAspectRatio="none" role="img" aria-label="Score ${score} on a scale from −100 to +100">
    <line x1="0" x2="${W}" y1="${axisY}" y2="${axisY}" stroke="${C.line}" stroke-width="1" vector-effect="non-scaling-stroke"/>
    ${zone(-100, -60, C.neg)}${zone(-60, -25, 'rgba(229,72,77,0.45)')}${zone(-25, 25, 'rgba(255,255,255,0.12)')}${zone(25, 60, 'rgba(76,195,138,0.45)')}${zone(60, 100, C.pos)}
    ${ticks.join('')}
  </svg>
  <div class="scale-labels" style="position:relative;height:16px;margin-top:-24px;font:12px var(--mono);color:var(--muted)">
    <span style="position:absolute;left:0">−100</span>
    <span style="position:absolute;left:20%;transform:translateX(-50%)">−60</span>
    <span style="position:absolute;left:37.5%;transform:translateX(-50%)">−25</span>
    <span style="position:absolute;left:62.5%;transform:translateX(-50%)">+25</span>
    <span style="position:absolute;left:80%;transform:translateX(-50%)">+60</span>
    <span style="position:absolute;right:0">+100</span>
  </div>
  <svg class="scale-marker" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"
    style="position:absolute;top:8px;left:calc(${(mx / W) * 100}% - 12px);width:24px;height:24px;overflow:visible">
    <circle cx="12" cy="12" r="5" fill="${C.bg}" stroke="${C.accent}" stroke-width="1.5"/>
    <circle cx="12" cy="12" r="1.5" fill="${C.accent}"/>
    <path d="M2 12h3M19 12h3M12 2v3M12 19v3" stroke="${C.accent}" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`;
}

function sparkline(closes, width = 96, height = 28) {
  const pts = closes.slice(-60);
  const min = Math.min(...pts), max = Math.max(...pts);
  const d = pts.map((v, i) =>
    `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * width).toFixed(1)},${(height - 2 - ((v - min) / (max - min || 1)) * (height - 4)).toFixed(1)}`
  ).join('');
  const color = pts.at(-1) >= pts[0] ? C.pos : C.neg;
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-opacity="0.85" stroke-width="1.25" stroke-linejoin="round"/></svg>`;
}
