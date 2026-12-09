const DEFAULT_WATCHLIST = [
  { symbol: 'BTC', class: 'crypto' }, { symbol: 'ETH', class: 'crypto' }, { symbol: 'SOL', class: 'crypto' },
  { symbol: 'SPY', class: 'etf' }, { symbol: 'QQQ', class: 'etf' }, { symbol: 'GLD', class: 'etf' },
  { symbol: 'AAPL', class: 'stock' }, { symbol: 'NVDA', class: 'stock' }, { symbol: 'TSLA', class: 'stock' },
];
const CLASS_LABEL = { crypto: 'Crypto', etf: 'ETF', stock: 'Stock' };
const MARKET_TITLE = { all: 'All markets', crypto: 'Crypto', etf: 'ETFs', stock: 'Stocks' };
const LIST_TITLE = { watchlist: 'My watchlist', suggested: 'Suggested by bot', portfolio: 'My portfolio', simulator: 'Simulator' };
const VIEWS = ['watchlist', 'suggested', 'portfolio', 'simulator'];

// What the bot scans for suggestions: popular names across the three markets
const SUGGEST_UNIVERSE = [
  ...['AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'AVGO', 'AMD', 'NFLX', 'JPM', 'LLY', 'COST', 'PLTR'].map(s => ['stock', s]),
  ...['VOO', 'VTI', 'IWM', 'XLK', 'SMH', 'XLE', 'TLT', 'SCHD'].map(s => ['etf', s]),
  ...['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'ADA', 'AVAX', 'LINK', 'DOGE', 'SUI'].map(s => ['crypto', s]),
].map(([cls, s]) => TICKERS.find(t => t.class === cls && t.symbol === s)).filter(Boolean);
const SUGGEST_MIN = 25; // buy or strong buy

// Five ratings from the model's score (−100 to +100). Buy and Sell start at ±25, Strong at ±60.
const RATINGS = [
  { key: 'strong-buy', label: 'Strong buy', min: 60 },
  { key: 'buy', label: 'Buy', min: 25 },
  { key: 'hold', label: 'Hold', min: -24 },
  { key: 'sell', label: 'Sell', min: -59 },
  { key: 'strong-sell', label: 'Strong sell', min: -Infinity },
];
const ratingOf = score => RATINGS.find(r => score >= r.min);

const RANGES = [['1d', '1D'], ['5d', '5D'], ['1m', '1M'], ['6m', '6M'], ['1y', '1Y'], ['all', 'All']];
const RANGE_DAYS = { '1m': 30, '6m': 182, '1y': 365 };
const RANGE_TEXT = { '1d': 'today', '5d': 'over the past 5 days', '1m': 'over the past month', '6m': 'over the past 6 months', '1y': 'over the past year' };
const ICON_STAR = '<svg class="icon star" viewBox="0 0 24 24" aria-hidden="true"><path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/></svg>';
const ICON_X = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
const ICON_CHEVRON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

const state = {
  watchlist: JSON.parse(localStorage.getItem('watchlist') || 'null') || DEFAULT_WATCHLIST,
  settings: JSON.parse(localStorage.getItem('settings') || '{}'),
  results: {},          // key -> { history, pred, bt }
  filter: 'all',        // asset class
  selected: null,       // nothing open until you click
  range: 'all',         // chart range, everything by default
  chart: null,          // what the chart last drew, for redraws on resize
  detailKey: null,      // which asset the detail panel currently shows
  view: ['suggested', 'portfolio', 'simulator'].includes(localStorage.getItem('listView')) ? localStorage.getItem('listView') : 'watchlist',
  // Pretend money traded at real prices: { start, cash, lots: [{ id, symbol, class, name, coinId, qty, price, t }] }
  sim: JSON.parse(localStorage.getItem('sim') || 'null') || { start: 10000, cash: 10000, lots: [] },
  simResetArmed: false,
  // Every buy you record: { id, symbol, class, name, coinId, qty, price, date }
  lots: JSON.parse(localStorage.getItem('holdings') || '[]'),
  removedLot: null,     // the last buy you removed, so it can be undone
  live: {},             // key -> { price, t } from the live streams
  preview: null,        // an asset opened from search but not saved; shown until you look at something else
  scan: { running: false, done: 0, total: 0, at: null }, // the bot's scan for suggestions
  listAnimAt: performance.now(), // when the list last started its cascade
  ratingSeen: {},       // key -> rating last shown, so a new or changed rating can pop
  ratingPopAt: {},      // key -> when that pop started
};
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Rows are rebuilt as prices arrive, so animations use a negative delay to resume where they were
// instead of starting over.
function rowMotion(i) {
  const delay = i * 45 - (performance.now() - state.listAnimAt);
  return delay > -520 ? { cls: ' enter', style: `animation-delay:${Math.round(delay)}ms` } : { cls: '', style: '' };
}
function ratingMotion(k, label) {
  const now = performance.now();
  if (state.ratingSeen[k] !== label) { state.ratingSeen[k] = label; state.ratingPopAt[k] = now; }
  const elapsed = now - (state.ratingPopAt[k] ?? -1e9);
  return elapsed < 420 ? { cls: ' pop', style: `animation-delay:${-Math.round(elapsed)}ms` } : { cls: '', style: '' };
}

// Rolls a number up to its value
function countUp(el, to, fmt, from = 0, ms = 700) {
  if (!el) return;
  if (reduceMotion()) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = t => {
    const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (p < 1 && el.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const replay = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

const $ = sel => document.querySelector(sel);
const keyOf = a => a.class + ':' + a.symbol;
const saveWatchlist = () => localStorage.setItem('watchlist', JSON.stringify(state.watchlist));
const fmtPct = v => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`;
const fmtScore = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
const nameOf = a => a.name || ASSET_NAMES[a.symbol] || CLASS_LABEL[a.class];
const demoTag = r => (r.history.source === 'demo' ? '<span class="tag">demo</span>' : '');
const ratingHtml = (score, m) => { const r = ratingOf(score); return `<span class="rating r-${r.key}${m ? m.cls : ''}" style="${m ? m.style : ''}">${r.label}</span>`; };
const toDate = s => (s.length === 10 ? new Date(s + 'T00:00:00') : new Date(s));
// Times are always 24-hour, e.g. 09:30 and 16:00
const fmtTime = d => d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fmtDay = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// Each factor's points as a letter grade, shown in the breakdown.
function grade(points, max) {
  if (points == null || !max) return { letter: '–', cls: 'none' };
  const n = points / max;
  const steps = [[0.75, 'A+', 'g-a'], [0.55, 'A', 'g-a'], [0.4, 'A−', 'g-a'], [0.25, 'B+', 'g-b'], [0.15, 'B', 'g-b'],
    [0.05, 'B−', 'g-b'], [-0.05, 'C', ''], [-0.15, 'D+', 'g-d'], [-0.25, 'D', 'g-d'], [-0.4, 'D−', 'g-d']];
  for (const [min, letter, cls] of steps) if (n >= min) return { letter, cls };
  return { letter: 'F', cls: 'g-f' };
}

// ---- Portfolio: your buys, valued at the latest price ----
const saveLots = () => localStorage.setItem('holdings', JSON.stringify(state.lots));
const lotAsset = l => ({ symbol: l.symbol, class: l.class, ...(l.name ? { name: l.name } : {}), ...(l.coinId ? { id: l.coinId } : {}) });
const lotsOf = k => state.lots.filter(l => keyOf(l) === k);
const priceOf = k => state.results[k]?.history.closes.at(-1);
const fmtMoney = v => '$' + (Math.abs(v) >= 0.01 || v === 0
  ? Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.abs(v).toPrecision(3));
const fmtSignedMoney = v => (v >= 0 ? '+' : '−') + fmtMoney(v);
const fmtQty = v => v.toLocaleString('en-US', { maximumFractionDigits: 8 });
const unitsOf = (a, qty) => (a.class === 'crypto' ? a.symbol : qty === 1 ? 'share' : 'shares');
const parseNum = s => { const n = parseFloat(String(s).trim().replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };

// Totals for a set of buys. Value is null until the price has loaded.
function position(lots) {
  let qty = 0, cost = 0, value = 0, priced = true;
  for (const l of lots) {
    qty += l.qty; cost += l.qty * l.price;
    const p = priceOf(keyOf(l));
    if (p == null) priced = false; else value += l.qty * p;
  }
  return { qty, cost, value: priced ? value : null, gain: priced ? value - cost : null, pct: priced && cost ? (value / cost - 1) * 100 : null };
}
const saveSim = () => localStorage.setItem('sim', JSON.stringify(state.sim));
const assetsOfLots = lots => {
  const seen = new Map();
  lots.forEach(l => { if (!seen.has(keyOf(l))) seen.set(keyOf(l), lotAsset(l)); });
  return [...seen.values()];
};
const simAssets = () => assetsOfLots(state.sim.lots);
const simLotsOf = k => state.sim.lots.filter(l => keyOf(l) === k);
const isHoldView = () => state.view === 'portfolio' || state.view === 'simulator';
const viewLotsOf = k => (state.view === 'simulator' ? simLotsOf(k) : lotsOf(k));
// what the pretend account is worth right now: cash plus every open trade at the live price
function simTotals(filter = () => true) {
  const pos = position(state.sim.lots.filter(filter));
  const total = pos.value == null ? null : state.sim.cash + position(state.sim.lots).value;
  return { ...pos, total, gainTotal: total == null ? null : total - state.sim.start, pctTotal: total == null ? null : (total / state.sim.start - 1) * 100 };
}

const heldAssets = () => {
  const seen = new Map();
  state.lots.forEach(l => { if (!seen.has(keyOf(l))) seen.set(keyOf(l), lotAsset(l)); });
  return [...seen.values()];
};

// ---- Data ----
async function analyze(asset) {
  const history = await loadHistory(asset, state.settings);
  let pred;
  if (state.settings.botUrl) {
    try { pred = await predictWithBot(state.settings.botUrl, asset, history); }
    catch (e) { console.warn('Bot failed, using built-in model:', e.message); }
  }
  pred = pred || predict(history.closes);
  state.results[keyOf(asset)] = { history, pred, bt: backtest(history.closes) };
  applyLive(keyOf(asset));
}

let queue = Promise.resolve(), pending = 0;
function enqueue(job) {
  pending++;
  $('#refreshBtn').disabled = true;
  $('#refreshLabel').textContent = 'Loading';
  queue = queue.then(job).catch(e => console.error(e)).finally(() => {
    if (--pending === 0) { $('#refreshBtn').disabled = false; $('#refreshLabel').textContent = 'Refresh'; }
  });
  return queue;
}

// Sequential to stay inside free API rate limits; render as each one arrives.
const refreshAll = () => enqueue(async () => {
  const seen = new Set();
  const assets = [...state.watchlist, ...heldAssets(), ...simAssets(), ...(state.preview ? [state.preview] : [])].filter(a => !seen.has(keyOf(a)) && seen.add(keyOf(a)));
  for (const asset of assets) {
    try { await analyze(asset); } catch (e) { console.error(asset.symbol, e); }
    render();
  }
});

// The bot rates every asset in its universe and keeps the buys
const pause = ms => new Promise(r => setTimeout(r, ms));
const scanSuggestions = () => {
  if (state.scan.running) return queue;
  state.scan = { running: true, done: 0, total: SUGGEST_UNIVERSE.length, at: null };
  render();
  return enqueue(async () => {
    for (const asset of SUGGEST_UNIVERSE) {
      const k = keyOf(asset);
      if (!state.results[k]) {
        // Only prices that aren't saved yet hit the network; space those out for the free services' rate limits
        const cacheKey = asset.class === 'crypto' ? 'px:crypto:365:' + asset.symbol.toLowerCase() : 'px:eq:' + asset.symbol;
        const fetches = (asset.class === 'crypto' || serverAvailable || state.settings.tdKey || state.settings.avKey) && !cacheGet(cacheKey, CACHE_MINUTES[asset.class]);
        try { await analyze(asset); } catch (e) { console.error(asset.symbol, e); }
        // Coinbase ~10/s, Alpha Vantage 5/min; Twelve Data paces itself in data.js
        if (fetches) await pause(asset.class === 'crypto' ? 400 : serverAvailable ? 200 : state.settings.tdKey ? 0 : 12500);
      }
      state.scan.done++;
      render();
    }
    state.scan.running = false;
    state.scan.at = new Date();
    render();
  });
};

// ---- List ----
const inClass = a => state.filter === 'all' || a.class === state.filter;
const isSaved = k => state.watchlist.some(a => keyOf(a) === k);
const previewing = () => (state.preview && state.view === 'watchlist' && !isSaved(keyOf(state.preview)) ? state.preview : null);
const assetByKey = k => state.watchlist.find(a => keyOf(a) === k) || (state.preview && keyOf(state.preview) === k ? state.preview : null) || SUGGEST_UNIVERSE.find(a => keyOf(a) === k) || heldAssets().find(a => keyOf(a) === k) || simAssets().find(a => keyOf(a) === k);
const suggestions = () => SUGGEST_UNIVERSE.filter(a => (state.results[keyOf(a)]?.pred.score ?? -Infinity) >= SUGGEST_MIN);
const baseAssets = () => (state.view === 'suggested' ? suggestions() : state.view === 'portfolio' ? heldAssets() : state.view === 'simulator' ? simAssets() : state.watchlist);
function visibleAssets() {
  const scoreOf = a => state.results[keyOf(a)]?.pred.score ?? -Infinity;
  const valueOf = a => position(viewLotsOf(keyOf(a))).value ?? -Infinity;
  const sorted = baseAssets()
    .filter(inClass)
    // your biggest holding first; otherwise strongest buy at the top, strongest sell at the bottom
    .sort(isHoldView() ? (a, b) => valueOf(b) - valueOf(a) : (a, b) => scoreOf(b) - scoreOf(a));
  const p = previewing();
  return p ? [p, ...sorted] : sorted; // a searched asset sits on top until you save it or move on
}

function render() {
  live.sync(liveAssets(), state.settings);
  renderNav();
  renderHeader();

  $('#assetList').innerHTML = visibleAssets().map((a, i) => {
    const k = keyOf(a), r = state.results[k], m = rowMotion(i);
    const rm = r ? ratingMotion(k, ratingOf(r.pred.score).key) : null;
    const isPreview = previewing() === a;
    return `<li class="item${m.cls}${isHoldView() ? ' holding' : ''}${isPreview ? ' preview' : ''} ${state.selected === k ? 'selected' : ''}" style="${m.style}" data-key="${k}" tabindex="0" role="button"
        aria-expanded="${state.selected === k}" aria-label="${a.symbol}, ${r ? ratingOf(r.pred.score).label : 'loading'}">
      <div class="item-main">
        <div><span class="sym">${a.symbol}</span>${r ? demoTag(r) : ''}${r?.pred.fromBot ? '<span class="tag">bot</span>' : ''}${isPreview ? '<span class="tag">not saved</span>' : ''}</div>
        <div class="sub">${isHoldView() ? holdingSub(a) : nameOf(a)}</div>
      </div>
      ${isHoldView() ? holdingValue(a) : ''}
      ${r ? sparkHtml(r.history, k) : '<span class="spark"></span>'}
      ${r ? ratingHtml(r.pred.score, rm) : '<span class="rating loading">Loading</span>'}
      ${isHoldView() ? '' : starBtn(a)}
    </li>`;
  }).join('') || `<li class="list-empty">${emptyText()}</li>`;
  renderListHead();
  renderBalance();
  renderSimSummary();
  if ($('#simBody')) renderSimTrade();
  if ($('#positionBody')) renderPosition();
  document.querySelectorAll('.save-btn').forEach(b => {
    const saved = isSaved(b.dataset.star);
    b.classList.toggle('saved', saved);
    b.setAttribute('aria-pressed', saved);
    b.querySelector('span').textContent = saved ? 'Saved' : 'Save';
  });

  const open = !!state.selected;
  $('#workspace').classList.toggle('open', open);
  $('#detail').hidden = !open;
  $('#simPanel').hidden = !open;
  if (open && state.detailKey !== state.selected) renderDetail();
}

// Mini chart of the last 5 days of daily closes, in every list
const sparkAt = {};
function sparkHtml(h, k) {
  // draw the line in once, when it first appears; later re-renders continue or skip the animation
  const now = performance.now(), since = now - (sparkAt[k] ??= now), draw = since < 700;
  const last = toDate(h.dates.at(-1)), from = last - 5 * 864e5;
  let i = h.dates.length - 1;
  while (i > 0 && toDate(h.dates[i - 1]) >= from) i--;
  const pts = h.closes.slice(Math.max(0, i - 1)); // include the close just before, so the line covers 5 full days
  if (pts.length < 2) return '<span class="spark"></span>';
  const W = 64, H = 22, lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1;
  const xy = pts.map((v, j) => [(j / (pts.length - 1)) * W, 1 + (H - 2) * (1 - (v - lo) / span)]);
  const d = xy.map(([x, y], j) => `${j ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const chg = (pts.at(-1) / pts[0] - 1) * 100, dir = chg >= 0 ? 'up' : 'down';
  const [ex, ey] = xy.at(-1);
  return `<span class="spark ${dir}${draw ? ' draw' : ''}" style="${draw ? `--spark-delay:${-Math.round(since)}ms` : ''}" title="5-day change ${fmtPct(chg)}">
    <svg viewBox="-2 0 ${W + 4} ${H}" width="${W + 4}" height="${H}" aria-hidden="true">
      <path d="${d}L${W} ${H}L0 ${H}Z" class="spark-fill"/><path d="${d}" class="spark-line" pathLength="1"/>
      <circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="2"/></svg>
    <span class="spark-chg num">${fmtPct(chg)} 5d</span></span>`;
}

function holdingSub(a) {
  const pos = position(viewLotsOf(keyOf(a)));
  return `${fmtQty(pos.qty)} ${unitsOf(a, pos.qty)}`;
}
function holdingValue(a) {
  const pos = position(viewLotsOf(keyOf(a)));
  if (pos.value == null) return '<div class="holding-value"><span class="muted">Loading</span></div>';
  return `<div class="holding-value"><div class="num">${fmtMoney(pos.value)}</div>
    <div class="num small ${pos.gain >= 0 ? 'up' : 'down'}">${fmtPct(pos.pct)}</div></div>`;
}

// Your total, in the top bar and above the Portfolio list
function renderBalance() {
  const btn = $('#balanceBtn');
  btn.hidden = !state.lots.length;
  const all = position(state.lots);
  if (!btn.hidden) {
    btn.querySelector('.balance-value').textContent = all.value == null ? 'Loading' : fmtMoney(all.value);
    const chg = btn.querySelector('.balance-change');
    chg.textContent = all.pct == null ? '' : fmtPct(all.pct);
    chg.className = 'balance-change ' + (all.gain >= 0 ? 'up' : 'down');
  }
  const box = $('#portfolioSummary');
  box.hidden = state.view !== 'portfolio' || !state.lots.length;
  if (box.hidden) return;
  const pos = position(state.lots.filter(inClass));
  const label = state.filter === 'all' ? 'Balance' : `${MARKET_TITLE[state.filter]} balance`;
  box.innerHTML = pos.value == null ? `<div class="sum-label">${label}</div><div class="sum-value muted">Loading prices</div>` : `
    <div class="sum-label">${label}</div>
    <div class="sum-value num">${fmtMoney(pos.value)}</div>
    <div class="sum-row"><span>Invested ${fmtMoney(pos.cost)}</span>
      <span class="num ${pos.gain >= 0 ? 'up' : 'down'}">${fmtSignedMoney(pos.gain)} (${fmtPct(pos.pct)})</span></div>`;
}

// The pretend account: balance, set starting money, reset
function renderSimSummary() {
  const box = $('#simSummary');
  box.hidden = state.view !== 'simulator';
  if (box.hidden) return;
  const t = simTotals(inClass), sim = state.sim;
  const totalText = t.total == null ? 'Loading prices' : fmtMoney(t.total);
  const head = `
    <div class="sum-label">Simulated balance</div>
    <div class="sum-value num${t.total == null ? ' muted' : ''}" id="simTotal">${totalText}</div>
    <div class="sum-row"><span>Started with ${fmtMoney(sim.start)}</span>
      ${t.gainTotal == null ? '' : `<span class="num ${t.gainTotal >= 0 ? 'up' : 'down'}">${fmtSignedMoney(t.gainTotal)} (${fmtPct(t.pctTotal)})</span>`}</div>
    <div class="sum-row"><span>Cash ${fmtMoney(sim.cash)}</span><span>In trades ${t.value == null ? '…' : fmtMoney(position(sim.lots).value)}</span></div>`;
  // keep the controls alive while live prices update the numbers, so typing isn't lost
  if (!box.querySelector('#simControls')) {
    box.innerHTML = `<div id="simHead"></div>
      <form class="sim-controls" id="simControls" novalidate>
        <label for="simStart">Starting balance, USD</label>
        <div class="sim-row">
          <input id="simStart" type="text" inputmode="decimal" autocomplete="off" />
          <button class="btn secondary small-btn" type="submit">Set</button>
          <button class="btn secondary small-btn reset-btn" type="button" id="simReset">Reset</button>
        </div>
        <div class="sim-msg" id="simMsg" role="status"></div>
      </form>`;
    $('#simStart').value = sim.start;
  }
  $('#simHead').innerHTML = head;
  const reset = $('#simReset');
  reset.textContent = state.simResetArmed ? 'Click again to reset' : 'Reset';
  reset.classList.toggle('armed', state.simResetArmed);
}

function setSimStart(amount) {
  const sim = state.sim, spent = sim.start - sim.cash; // money tied up in open trades (at what you paid)
  if (!(amount > 0)) return 'Enter an amount above 0';
  if (amount < spent) return `Your open trades cost ${fmtMoney(spent)}. Use Reset to start over with less`;
  sim.cash = amount - spent; sim.start = amount;
  saveSim(); render();
  return `Starting balance set to ${fmtMoney(amount)}`;
}
function resetSim() {
  state.sim = { start: state.sim.start, cash: state.sim.start, lots: [] };
  state.simResetArmed = false;
  saveSim(); render();
}
$('#simSummary').addEventListener('submit', e => {
  e.preventDefault();
  $('#simMsg').textContent = setSimStart(parseNum($('#simStart').value));
});
$('#simSummary').addEventListener('click', e => {
  if (!e.target.closest('#simReset')) return;
  if (!state.simResetArmed) {
    state.simResetArmed = true; renderSimSummary();
    setTimeout(() => { if (state.simResetArmed) { state.simResetArmed = false; renderSimSummary(); } }, 4000);
    return;
  }
  resetSim();
  $('#simMsg').textContent = `Reset. You have ${fmtMoney(state.sim.cash)} to trade with`;
});

function starBtn(a) {
  const k = keyOf(a), saved = isSaved(k), pop = state.starPop === k ? ' pop' : '';
  return `<button class="icon-btn star-btn${saved ? ' saved' : ''}${pop}" data-star="${k}" aria-pressed="${saved}"
    aria-label="${saved ? `Remove ${a.symbol} from your watchlist` : `Save ${a.symbol} to your watchlist`}"
    title="${saved ? 'Saved to your watchlist' : 'Save to your watchlist'}">${ICON_STAR}</button>`;
}

function emptyText() {
  if (state.view === 'watchlist') return 'Nothing saved here yet. Search above, or save one from Suggested by bot';
  if (state.view === 'simulator') return state.sim.lots.length
    ? `No simulated ${MARKET_TITLE[state.filter].toLowerCase()} trades`
    : 'No simulated trades yet. Open an asset in Watchlist or Suggested and press Buy in its Simulator section';
  if (state.view === 'portfolio') return state.lots.length
    ? `You don't hold any ${MARKET_TITLE[state.filter].toLowerCase()}`
    : 'No buys recorded yet. Open any asset and use Add a buy to start tracking your balance';
  if (state.scan.running) return 'Scanning. Buys show up here as the bot finds them';
  if (!state.scan.at) return 'The bot hasn\'t scanned yet';
  return state.filter === 'all' ? 'The bot found no buys right now' : `The bot found no buys in ${MARKET_TITLE[state.filter].toLowerCase()} right now`;
}

// The switch between the two lists, with the scan's progress under it
function renderListHead() {
  document.querySelectorAll('.list-tab').forEach(b => {
    const on = b.dataset.view === state.view;
    b.classList.toggle('active', on); b.setAttribute('aria-selected', on);
  });
  $('#countWatchlist').textContent = state.watchlist.filter(inClass).length;
  $('#countSuggested').textContent = state.scan.at || state.scan.done ? suggestions().filter(inClass).length : '';
  $('#countPortfolio').textContent = state.lots.length ? heldAssets().filter(inClass).length : '';
  $('#countSimulator').textContent = state.sim.lots.length ? simAssets().filter(inClass).length : '';
  const status = $('#scanStatus');
  status.hidden = state.view !== 'suggested';
  if (status.hidden) return;
  const { running, done, total, at } = state.scan;
  status.classList.toggle('running', running);
  status.innerHTML = running
    ? `<span>Scanning ${done} of ${total}</span><span class="scan-bar"><span style="width:${(done / total) * 100}%"></span></span>`
    : at ? `<span>Scanned ${total} popular assets at ${fmtTime(at)}, showing buy and strong buy</span><button class="link-btn" id="rescan">Scan again</button>`
      : '';
}

function renderNav() {
  const list = baseAssets();
  const counts = { all: list.length, crypto: 0, etf: 0, stock: 0 };
  list.forEach(a => { counts[a.class]++; });
  document.querySelectorAll('[data-count]').forEach(el => { el.textContent = counts[el.dataset.count] || ''; });
  document.querySelectorAll('.nav-item[data-class]').forEach(el => el.classList.toggle('active', el.dataset.class === state.filter));
}

function renderHeader() {
  // say plainly when prices on screen are made up
  const demo = visibleAssets().filter(x => state.results[keyOf(x)]?.history.source === 'demo');
  const note = $('#demoNotice');
  note.hidden = !demo.length;
  if (demo.length) note.innerHTML = `
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
    <span><strong>${demo.length === 1 ? demo[0].symbol + ' shows' : demo.length + ' assets show'} demo prices, not real ones</strong>
      (${demo.slice(0, 6).map(x => x.symbol).join(', ')}${demo.length > 6 ? '…' : ''}).
      ${demo.some(x => x.class !== 'crypto') && !serverAvailable
        ? 'Start the site with <code>start.bat</code> for real stock prices, or add free keys in Settings'
        : "The price sources couldn't be reached just now. Press Refresh to try again"}</span>
    ${demo.some(x => x.class !== 'crypto') && !serverAvailable ? '<button class="btn secondary small-btn" data-open-settings>Add keys</button>' : ''}`;
  const crumbs = [`<button data-crumb="markets">Markets</button>`];
  if (state.filter !== 'all') crumbs.push(`<span>${MARKET_TITLE[state.filter]}</span>`);
  $('#crumbs').innerHTML = crumbs.join(ICON_CHEVRON);

  const base = LIST_TITLE[state.view];
  if ($('#pageTitle').textContent !== base) { $('#pageTitle').textContent = base; replay($('#pageTitle'), 'swap'); }
  const n = visibleAssets().length, things = `${n} ${n === 1 ? 'asset' : 'assets'}`;
  $('#pageSub').textContent = state.view === 'suggested'
    ? 'Assets the bot rates buy or strong buy right now. Star the ones you like to save them to your watchlist'
    : state.view === 'portfolio'
      ? `${things} you own, valued at the latest price. Open one to add or remove a buy`
      : state.view === 'simulator'
        ? 'Practice with pretend money at real, live prices. See what your trades would be worth if they were real'
      : `${things} you saved, rated from strong sell to strong buy. Select one to see why`;
}

function dropPreview(keep) {
  if (state.preview && keyOf(state.preview) !== keep) state.preview = null;
}
function selectAsset(k) {
  state.selected = state.selected === k ? null : k; // clicking the open one closes it
  dropPreview(state.selected);
  state.detailKey = null;
  render();
  if (state.selected && window.matchMedia('(max-width: 900px)').matches) {
    $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
function closeDetail() {
  const k = state.selected;
  state.selected = null; state.detailKey = null;
  dropPreview(null);
  render();
  document.querySelector(`.item[data-key="${k}"]`)?.focus();
}

// ---- Live prices: every tick updates today's close, so ratings, charts and balances follow the market ----
function liveAssets() {
  const seen = new Map();
  const add = a => { if (a && !seen.has(keyOf(a))) seen.set(keyOf(a), a); };
  state.watchlist.forEach(add); heldAssets().forEach(add); simAssets().forEach(add); add(state.preview);
  if (state.selected) add(assetByKey(state.selected));
  if (state.view === 'suggested') suggestions().forEach(add);
  return [...seen.values()];
}
const marketDay = (k, t) => new Date(t).toLocaleDateString('en-CA', { timeZone: k.startsWith('crypto:') ? 'UTC' : 'America/New_York' });
function applyLive(k) {
  const r = state.results[k], tick = state.live[k];
  if (!r || !tick || r.history.source !== 'live') return false; // never mix live prices into demo data
  const h = r.history, day = marketDay(k, tick.t), last = h.dates.at(-1);
  if (day === last) h.closes[h.closes.length - 1] = tick.price;
  else if (day > last) { h.closes.push(tick.price); h.dates.push(day); }
  else return false;
  return true;
}
function liveText(k) {
  const tick = state.live[k];
  if (!tick || state.results[k]?.history.source !== 'live') return '';
  return `<span class="live-dot" aria-hidden="true"></span>Live, ${fmtTime(new Date(tick.t))}:${String(new Date(tick.t).getSeconds()).padStart(2, '0')}`;
}

const liveDirty = new Set();
live.onTick((k, price, t) => {
  const prev = state.live[k];
  if (prev && prev.t > t) return;
  state.live[k] = { price, t };
  liveDirty.add(k);
});
setInterval(() => {
  if (!liveDirty.size) return;
  let changed = false;
  const now = Date.now();
  for (const k of liveDirty) {
    if (!applyLive(k)) continue;
    changed = true;
    const r = state.results[k];
    // re-score at most every 10s per asset; a bot's answer is left alone
    if (!r.pred.fromBot && !(now - (r.scoredAt || 0) < 10000)) { r.pred = predict(r.history.closes); r.scoredAt = now; }
  }
  liveDirty.clear();
  if (!changed) return;
  // don't rebuild the list under someone using it with the keyboard
  if (!document.activeElement?.closest('#assetList')) render();
  else { renderBalance(); renderSimSummary(); if ($('#positionBody')) renderPosition(); if ($('#simBody')) renderSimTrade(); }
  updateDetailLive();
}, 1500);

function updateDetailLive() {
  const k = state.selected, r = state.results[k];
  if (!r || state.detailKey !== k || !state.live[k]) return;
  const price = r.history.closes.at(-1), dayChg = (price / r.history.closes.at(-2) - 1) * 100;
  const big = $('#bigPrice');
  if (big && big.textContent !== '$' + fmtPrice(price)) {
    const up = price >= parseFloat(big.textContent.replace(/[$,]/g, ''));
    big.textContent = '$' + fmtPrice(price);
    big.classList.remove('tick-up', 'tick-down'); void big.offsetWidth; big.classList.add(up ? 'tick-up' : 'tick-down');
  }
  const chg = $('#dayChg');
  if (chg) { chg.textContent = `${fmtPct(dayChg)} vs previous close`; chg.className = `sub num ${dayChg >= 0 ? 'up' : 'down'}`; }
  const stamp = $('#liveStamp');
  if (stamp) stamp.innerHTML = liveText(k);
  if (state.chart?.pin != null) renderPin();
  // move the last point of a daily chart, unless you're reading or dragging it
  const ch = state.chart;
  if (ch && !ch.intraday && !drag && !document.querySelector('.chart-area:hover')) {
    const s = ch.series;
    if (s.dates.at(-1) === r.history.dates.at(-1) && s.closes.at(-1) !== price) { s.closes[s.closes.length - 1] = price; paintChart(); }
  }
}

// ---- Detail on the right ----
function renderDetail() {
  const r = state.results[state.selected];
  const asset = assetByKey(state.selected);
  if (!r || !asset) { $('#detail').innerHTML = '<div class="empty">Loading</div>'; $('#simPanel').innerHTML = ''; return; }
  state.detailKey = state.selected;
  const { history, pred, bt } = r;
  const price = history.closes.at(-1);
  const dayChg = (price / history.closes.at(-2) - 1) * 100;
  const lastDate = toDate(history.dates.at(-1)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const source = history.source === 'demo' ? 'Demo data' : 'Live';

  $('#detail').innerHTML = `
    <div class="detail-head">
      <div>
        <div class="title-row">
          <h2 class="detail-title">${asset.symbol}</h2>
          <button class="save-btn${isSaved(keyOf(asset)) ? ' saved' : ''}" data-star="${keyOf(asset)}" aria-pressed="${isSaved(keyOf(asset))}">
            ${ICON_STAR}<span>${isSaved(keyOf(asset)) ? 'Saved' : 'Save'}</span></button>
        </div>
        <div class="sub">${nameOf(asset)} · ${CLASS_LABEL[asset.class]} · <span id="liveStamp">${liveText(state.selected) || `${source}, close ${lastDate}`}</span></div>
      </div>
      <div class="detail-price">
        <div class="big-price" id="bigPrice">$${fmtPrice(price)}</div>
        <div class="sub num ${dayChg >= 0 ? 'up' : 'down'}" id="dayChg">${fmtPct(dayChg)} vs previous close</div>
      </div>
      <button class="icon-btn close-btn" id="closeDetail" aria-label="Close details">${ICON_X}</button>
    </div>

    <div class="reading">
      ${ratingHtml(pred.score)}
      <span class="score" id="scoreNum">${fmtScore(pred.score)}</span><span class="of">on a scale of −100 to +100</span>
    </div>
    <div class="scale">${scaleSvg(pred.score)}</div>

    <div class="chart-bar">
      <div class="ranges" role="group" aria-label="Chart range">
        ${RANGES.map(([id, label]) => `<button class="range ${state.range === id ? 'active' : ''}" data-range="${id}" aria-pressed="${state.range === id}">${label}</button>`).join('')}
      </div>
      <div class="range-change" id="rangeChange"></div>
    </div>
    <div class="legend" id="legend"></div>
    <div class="pin-info" id="pinInfo" hidden></div>
    <div class="chart-area">
      <canvas id="priceChart" class="chart"></canvas>
      <div class="pin-layer" aria-hidden="true" hidden><div class="pin-x"></div><div class="pin-dot"></div></div>
      <div class="hover-layer" aria-hidden="true">
        <div class="hv-x"></div><div class="hv-y"></div><div class="hv-dot"></div>
        <div class="hv-tag"></div>
        <div class="hv-tip"><div class="hv-price"></div><div class="hv-date"></div></div>
      </div>
      <div class="chart-loading" id="chartLoading" hidden>Loading prices</div>
    </div>

    <div class="trade-grid">
    <section class="position trade-card" aria-labelledby="positionTitle">
      <div class="position-head">
        <h3 id="positionTitle">Your position</h3>
        <button class="btn secondary small-btn" id="addBuyToggle" aria-expanded="false" aria-controls="buyForm">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>Add a buy</button>
      </div>
      <div id="positionBody"></div>
      <form class="buy-form" id="buyForm" hidden novalidate>
        <label>Quantity
          <input id="buyQty" type="text" inputmode="decimal" autocomplete="off" placeholder="${asset.class === 'crypto' ? '0.00125' : '10'}" />
          <span class="hint">${asset.class === 'crypto' ? asset.symbol : 'Shares'}, fractions are fine</span>
        </label>
        <label>Price per ${asset.class === 'crypto' ? 'coin' : 'share'}, USD
          <input id="buyPrice" type="text" inputmode="decimal" autocomplete="off" />
          <span class="hint">What you paid, today's close is filled in</span>
        </label>
        <label>Date
          <input id="buyDate" type="date" />
        </label>
        <div class="buy-actions">
          <span class="buy-error" id="buyError" role="alert"></span>
          <span class="buy-total" id="buyTotal"></span>
          <button class="btn secondary" type="button" id="buyCancel">Cancel</button>
          <button class="btn primary" type="submit">Save buy</button>
        </div>
      </form>
    </section>

    </div>

    <div class="detail-cols">
      <div>
        <h3>Why it's rated ${ratingOf(pred.score).label.toLowerCase()}</h3>
        <ul class="reasons">
          ${pred.reasons.map(x => {
            const g = grade(x.points, x.max);
            return `<li><span>${x.label}</span>${x.key ? `<span class="chip ${g.cls}">${g.letter}</span>` : '<span></span>'}
              <span class="pts ${x.points > 0 ? 'up' : x.points < 0 ? 'down' : 'zero'}">${fmtScore(x.points)}</span></li>`;
          }).join('')}
        </ul>
      </div>
      <div>
        <h3>Backtest, last ${bt.days} days</h3>
        <div class="grid2">
          <div class="stat"><div class="label">Trend strategy, ${bt.trades} trades</div>
            <div class="value ${bt.strategy >= 0 ? 'up' : 'down'}" id="btStrategy">${fmtPct(bt.strategy)}</div></div>
          <div class="stat"><div class="label">Buy and hold</div>
            <div class="value ${bt.buyHold >= 0 ? 'up' : 'down'}" id="btHold">${fmtPct(bt.buyHold)}</div></div>
        </div>
        <p class="note">The strategy holds only while the 20-day average is above the 50-day average. Fees and slippage are not included.</p>
      </div>
    </div>`;

  renderPosition();
  $('#simPanel').innerHTML = `
    <section class="sim-trade" aria-labelledby="simTitle">
      <div class="position-head">
        <h3 id="simTitle">Simulator</h3>
        <button class="btn primary small-btn" id="simBuyToggle" aria-expanded="false" aria-controls="simForm">Buy</button>
      </div>
      <div id="simBody"></div>
      <form class="sim-form" id="simForm" hidden novalidate>
        <div class="sim-form-top"><span>Live price <b class="num" id="simDlgPrice"></b></span><span>Cash <b class="num" id="simDlgCash"></b></span></div>
        <label for="simAmount">How much, USD</label>
        <input id="simAmount" type="text" inputmode="decimal" autocomplete="off" placeholder="100" />
        <div class="chips" role="group" aria-label="Part of your cash">
          <button type="button" class="chip-btn" data-part="0.1">10%</button>
          <button type="button" class="chip-btn" data-part="0.25">25%</button>
          <button type="button" class="chip-btn" data-part="0.5">50%</button>
          <button type="button" class="chip-btn" data-part="1">Max</button>
        </div>
        <div class="sim-preview num" id="simPreview"></div>
        <span class="buy-error" id="simError" role="alert"></span>
        <div class="sim-actions">
          <button class="btn secondary" type="button" id="simCancel">Cancel</button>
          <button class="btn primary" type="submit">Buy at live price</button>
        </div>
      </form>
    </section>
`;
  renderSimTrade();
  countUp($('#bigPrice'), price, v => '$' + fmtPrice(v), price * 0.9);
  countUp($('#scoreNum'), pred.score, v => fmtScore(Math.round(v)), 0, 900);
  countUp($('#btStrategy'), bt.strategy, fmtPct, 0, 900);
  countUp($('#btHold'), bt.buyHold, fmtPct, 0, 900);
  drawRange();
}

let rangeToken = 0;
async function drawRange() {
  const r = state.results[state.selected];
  const asset = assetByKey(state.selected);
  if (!r || !asset || !$('#priceChart')) return;
  const token = ++rangeToken;
  const range = state.range;
  const intraday = range === '1d' || range === '5d';
  let series, ind = null, rsiVals = null;

  if (intraday) {
    $('#chartLoading').hidden = false;
    series = await loadIntraday(asset, range, state.settings, r.history.closes);
    if (token !== rangeToken || !$('#priceChart')) return; // a newer click won
    $('#chartLoading').hidden = true;
  } else {
    const { closes, dates } = r.history;
    let start = 0;
    if (RANGE_DAYS[range]) {
      const cutoff = toDate(dates.at(-1)); cutoff.setDate(cutoff.getDate() - RANGE_DAYS[range]);
      start = Math.max(0, dates.findIndex(d => toDate(d) >= cutoff));
    }
    series = { closes: closes.slice(start), dates: dates.slice(start), source: r.history.source };
    ind = { sma20: r.pred.indicators.sma20.slice(start), sma50: r.pred.indicators.sma50.slice(start) };
    rsiVals = r.pred.indicators.rsi.slice(start);
  }

  state.chart = { series, ind, rsiVals, intraday, view: { s: 0, e: series.closes.length - 1 }, pin: null };
  paintChart();
  replay($('#priceChart'), 'reveal');
  renderPin(); // a new range clears the comparison
  replay($('#rangeChange'), 'swap');

  const c = series.closes, chg = (c.at(-1) / c[0] - 1) * 100;
  const days = Math.round((toDate(series.dates.at(-1)) - toDate(series.dates[0])) / 86400000);
  const when = range === 'all' ? `over ${days} days of history` : RANGE_TEXT[range];
  $('#rangeChange').innerHTML = `<b class="${chg >= 0 ? 'up' : 'down'}">${fmtPct(chg)}</b> ${when}${series.source === 'demo' && intraday ? ' · demo data' : ''}`;
  updateZoomUi();
}

// Axis labels follow how much is on screen: months, then days, then 24-hour times
function axisFormat(dates, intraday) {
  const spanDays = (toDate(dates.at(-1)) - toDate(dates[0])) / 86400000;
  if (intraday && spanDays <= 1.5) return s => fmtTime(toDate(s));
  if (spanDays > 300) return s => toDate(s).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  return s => fmtDay(toDate(s));
}

const isZoomed = ch => ch && (ch.view.s > 0.5 || ch.view.e < ch.series.closes.length - 1.5);
function updateZoomUi() {
  const ch = state.chart, legend = $('#legend');
  if (!ch || !legend) return;
  const zoomed = isZoomed(ch);
  legend.innerHTML = (ch.intraday ? '<span>Intraday prices</span>' : '')
    + `<span class="zoom-hint">${zoomed ? 'Drag to move, double-click to reset' : 'Scroll on the chart to zoom'}. Click a point to compare it with now</span>`
    + (zoomed ? '<button class="zoom-reset" id="zoomReset">Reset zoom</button>' : '');
  $('.chart-area')?.classList.toggle('zoomed', zoomed);
}

function paintChart() {
  const ch = state.chart;
  if (!ch || !$('#priceChart')) return;
  const a = Math.max(0, Math.floor(ch.view.s)), b = Math.min(ch.series.closes.length - 1, Math.ceil(ch.view.e));
  ch.vis = { closes: ch.series.closes.slice(a, b + 1), dates: ch.series.dates.slice(a, b + 1), offset: a };
  // price line only, no averages
  ch.geom = drawPriceChart($('#priceChart'), ch.vis, null, axisFormat(ch.vis.dates, ch.intraday), 280);
  drawPin();
}

// ---- Click a point: how much it has moved from then to the live price ----
function pinDate(ch, i) {
  const d = toDate(ch.series.dates[i]);
  return ch.intraday ? `${fmtDay(d)}, ${fmtTime(d)}` : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
function drawPin() {
  const ch = state.chart, g = ch?.geom, layer = $('.pin-layer');
  if (!layer) return;
  const vi = ch?.pin == null ? -1 : ch.pin - ch.vis.offset;
  layer.hidden = !g || vi < 0 || vi >= g.n; // off screen when zoomed elsewhere
  if (layer.hidden) return;
  const px = g.x(vi), py = g.y(ch.vis.closes[vi]);
  layer.querySelector('.pin-x').style.cssText = `left:${px}px;top:${g.pad.t}px;height:${g.h - g.pad.t - g.pad.b}px`;
  layer.querySelector('.pin-dot').style.cssText = `left:${px}px;top:${py}px`;
}
function renderPin() {
  const ch = state.chart, box = $('#pinInfo');
  if (!box) return;
  box.hidden = ch?.pin == null;
  if (box.hidden) { drawPin(); return; }
  const then = ch.series.closes[ch.pin], now = priceOf(state.selected) ?? ch.series.closes.at(-1);
  const diff = now - then, pct = (now / then - 1) * 100, dir = diff >= 0 ? 'up' : 'down';
  box.className = 'pin-info ' + dir;
  box.innerHTML = `
    <span class="pin-from">From ${pinDate(ch, ch.pin)} <b class="num">$${fmtPrice(then)}</b></span>
    <span class="pin-arrow" aria-hidden="true">→</span>
    <span class="pin-to">now <b class="num">$${fmtPrice(now)}</b></span>
    <span class="pin-chg num ${dir}">${fmtPct(pct)} <span class="pin-abs">(${diff >= 0 ? '+' : '−'}$${fmtPrice(Math.abs(diff))})</span></span>
    <button class="icon-btn pin-clear" id="pinClear" aria-label="Clear the comparison" title="Clear">${ICON_X}</button>`;
  drawPin();
}
function pinAt(area, clientX) {
  const ch = state.chart, g = ch?.geom;
  if (!g) return;
  const plotW = g.w - g.pad.l - g.pad.r - 12, mx = clientX - area.getBoundingClientRect().left;
  if (mx < 0 || mx > g.w - g.pad.r + 8) return;
  const abs = Math.max(0, Math.min(g.n - 1, Math.round(((mx - g.pad.l) / plotW) * (g.n - 1)))) + ch.vis.offset;
  ch.pin = ch.pin === abs ? null : abs; // click the same point again to clear it
  renderPin();
}

// ---- Simulator trades for the open asset ----
function renderSimTrade() {
  const k = state.selected, asset = assetByKey(k), body = $('#simBody');
  if (!asset || !body) return;
  const price = priceOf(k), real = state.results[k]?.history.source === 'live';
  $('#simBuyToggle').disabled = !real || price == null;
  const lots = simLotsOf(k);
  if (!real) body.innerHTML = '<p class="position-empty">No real price for this asset right now, so it can\'t be traded in the simulator</p>';
  else if (!lots.length) body.innerHTML = `<p class="position-empty">Buy ${asset.symbol} with pretend money at the live price. You have ${fmtMoney(state.sim.cash)} cash in the simulator</p>`;
  else {
    const pos = position(lots);
    body.innerHTML = `
      <div class="sim-hold">
        <div><div class="pg-label">You hold</div><div class="pg-value num">${fmtQty(pos.qty)} <span class="pg-unit">${unitsOf(asset, pos.qty)}</span></div></div>
        <div><div class="pg-label">Paid</div><div class="pg-value num">${fmtMoney(pos.cost)}</div></div>
        <div><div class="pg-label">Worth now</div><div class="pg-value num">${pos.value == null ? '…' : fmtMoney(pos.value)}</div></div>
        <div><div class="pg-label">Gain</div><div class="pg-value num ${pos.gain >= 0 ? 'up' : 'down'}">${pos.gain == null ? '…' : fmtSignedMoney(pos.gain)}</div>
          ${pos.pct == null ? '' : `<div class="pg-sub num ${pos.gain >= 0 ? 'up' : 'down'}">${fmtPct(pos.pct)}</div>`}</div>
      </div>
      <div class="sim-sell"><span class="muted">Cash ${fmtMoney(state.sim.cash)}</span>
        <button class="btn secondary small-btn" id="simSell">Sell all at ${price == null ? 'live price' : '$' + fmtPrice(price)}</button></div>`;
  }
  updateSimPreview();
}
function simAmount() { return parseNum($('#simAmount')?.value ?? ''); }
function updateSimPreview() {
  const box = $('#simPreview');
  if (!box || $('#simForm').hidden) return;
  const k = state.selected, asset = assetByKey(k), price = priceOf(k), amt = simAmount();
  // the window's price follows the market while it's open
  $('#simDlgPrice').textContent = price == null ? '…' : '$' + fmtPrice(price);
  $('#simDlgCash').textContent = fmtMoney(state.sim.cash);
  box.textContent = amt > 0 && price
    ? `≈ ${fmtQty(+(amt / price).toPrecision(8))} ${unitsOf(asset, amt / price)} at $${fmtPrice(price)} · cash left ${fmtMoney(Math.max(0, state.sim.cash - amt))}`
    : `Cash available ${fmtMoney(state.sim.cash)}`;
}
// The buy form, inside the Simulator card
function openSimForm(show) {
  const form = $('#simForm'), toggle = $('#simBuyToggle');
  if (!form) return;
  form.hidden = !show; toggle.hidden = show; toggle.setAttribute('aria-expanded', show);
  $('#simError').textContent = '';
  if (show) { $('#simAmount').value = ''; updateSimPreview(); $('#simAmount').focus(); }
}
$('#simPanel').addEventListener('input', e => { if (e.target.id === 'simAmount') { $('#simError').textContent = ''; updateSimPreview(); } });
$('#simPanel').addEventListener('click', e => {
  if (e.target.closest('#simCancel')) { openSimForm(false); $('#simBuyToggle').focus(); return; }
  const chip = e.target.closest('[data-part]');
  if (chip) { $('#simAmount').value = (Math.floor(state.sim.cash * +chip.dataset.part * 100) / 100).toFixed(2); updateSimPreview(); $('#simAmount').focus(); }
});
$('#simPanel').addEventListener('click', e => {
  if (e.target.closest('#simBuyToggle')) return openSimForm(true);
  if (e.target.closest('#simSell')) {
    const k = state.selected, price = priceOf(k);
    if (price == null) return;
    const qty = simLotsOf(k).reduce((n, l) => n + l.qty, 0);
    state.sim.cash = +(state.sim.cash + qty * price).toFixed(2);
    state.sim.lots = state.sim.lots.filter(l => keyOf(l) !== k);
    saveSim(); render();
  }
});
$('#simPanel').addEventListener('submit', e => {
  if (e.target.id !== 'simForm') return;
  e.preventDefault();
  const k = state.selected, a = assetByKey(k), price = priceOf(k), amt = simAmount();
  const err = price == null ? 'No live price right now'
    : !(amt > 0) ? 'Enter how much to spend'
    : amt > state.sim.cash + 0.005 ? `You only have ${fmtMoney(state.sim.cash)} cash in the simulator` : '';
  if (err) { $('#simError').textContent = err; return; }
  const spend = Math.min(amt, state.sim.cash);
  state.sim.lots.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    symbol: a.symbol, class: a.class, ...(a.name ? { name: a.name } : {}), ...(a.id ? { coinId: a.id } : {}),
    qty: spend / price, price, t: Date.now() });
  state.sim.cash = +(state.sim.cash - spend).toFixed(2);
  saveSim();
  openSimForm(false);
  render();
  replay($('.sim-hold'), 'swap');
});

// ---- Your position in the open asset ----
function renderPosition() {
  const k = state.selected, asset = assetByKey(k), body = $('#positionBody');
  if (!asset || !body) return;
  const lots = lotsOf(k).sort((a, b) => b.date.localeCompare(a.date));
  const undo = state.removedLot && keyOf(state.removedLot) === k
    ? `<div class="undo-line">Removed a buy of ${fmtQty(state.removedLot.qty)} ${unitsOf(asset, state.removedLot.qty)} <button class="link-btn" id="undoLot">Undo</button></div>` : '';
  if (!lots.length) {
    body.innerHTML = undo + `<p class="position-empty">You haven't recorded a buy of ${asset.symbol}. Add one to see what it's worth now and count it in your balance</p>`;
    return;
  }
  const pos = position(lots), price = priceOf(k);
  const avg = pos.cost / pos.qty;
  body.innerHTML = undo + `
    <div class="position-grid">
      <div><div class="pg-label">You hold</div><div class="pg-value num">${fmtQty(pos.qty)} <span class="pg-unit">${unitsOf(asset, pos.qty)}</span></div></div>
      <div><div class="pg-label">Average buy price</div><div class="pg-value num">${fmtMoney(avg)}</div></div>
      <div><div class="pg-label">Worth now</div><div class="pg-value num">${pos.value == null ? '…' : fmtMoney(pos.value)}</div></div>
      <div><div class="pg-label">Gain</div><div class="pg-value num ${pos.gain >= 0 ? 'up' : 'down'}">${pos.gain == null ? '…' : fmtSignedMoney(pos.gain)}</div>
        ${pos.pct == null ? '' : `<div class="pg-sub num ${pos.gain >= 0 ? 'up' : 'down'}">${fmtPct(pos.pct)} since you bought</div>`}</div>
    </div>
    <ul class="lots">
      ${lots.map(l => {
        const now = price != null ? l.qty * price : null, g = now != null ? now - l.qty * l.price : null;
        return `<li>
          <span class="lot-date">${toDate(l.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
          <span class="lot-what num">${fmtQty(l.qty)} at ${fmtMoney(l.price)}</span>
          <span class="lot-gain num ${g == null ? '' : g >= 0 ? 'up' : 'down'}">${g == null ? '' : fmtSignedMoney(g)}</span>
          <button class="icon-btn lot-remove" data-remove-lot="${l.id}" aria-label="Remove the buy of ${fmtQty(l.qty)} on ${l.date}">${ICON_X}</button>
        </li>`;
      }).join('')}
    </ul>`;
}

function openBuyForm(show) {
  const form = $('#buyForm'), toggle = $('#addBuyToggle');
  if (!form) return;
  form.hidden = !show;
  toggle.setAttribute('aria-expanded', show);
  toggle.hidden = show;
  if (!show) return;
  const price = priceOf(state.selected);
  $('#buyQty').value = '';
  $('#buyPrice').value = price != null ? +price.toPrecision(price >= 1 ? 8 : 4) : '';
  const today = new Date(), iso = new Date(today - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  $('#buyDate').value = iso; $('#buyDate').max = iso;
  $('#buyError').textContent = ''; $('#buyTotal').textContent = '';
  $('#buyQty').focus();
}
function updateBuyTotal() {
  const q = parseNum($('#buyQty').value), pr = parseNum($('#buyPrice').value);
  $('#buyTotal').textContent = q > 0 && pr > 0 ? `Total ${fmtMoney(q * pr)}` : '';
}

$('#detail').addEventListener('input', e => { if (e.target.closest('#buyForm')) { updateBuyTotal(); $('#buyError').textContent = ''; } });
$('#detail').addEventListener('submit', e => {
  if (e.target.id !== 'buyForm') return;
  e.preventDefault();
  const qty = parseNum($('#buyQty').value), price = parseNum($('#buyPrice').value), date = $('#buyDate').value;
  const err = !(qty > 0) ? 'Enter how much you bought, more than 0'
    : !(price > 0) ? 'Enter the price you paid per unit'
    : !date ? 'Pick the date of the buy' : '';
  if (err) { $('#buyError').textContent = err; return; }
  const a = assetByKey(state.selected);
  state.lots.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    symbol: a.symbol, class: a.class, ...(a.name ? { name: a.name } : {}), ...(a.id ? { coinId: a.id } : {}), qty, price, date });
  state.removedLot = null;
  saveLots();
  openBuyForm(false);
  render();
  replay($('.position-grid'), 'swap');
});
$('#detail').addEventListener('click', e => {
  if (e.target.closest('#addBuyToggle')) { openBuyForm(true); return; }
  if (e.target.closest('#buyCancel')) { openBuyForm(false); $('#addBuyToggle').focus(); return; }
  const rm = e.target.closest('[data-remove-lot]');
  if (rm) {
    const lot = state.lots.find(l => l.id === rm.dataset.removeLot);
    state.lots = state.lots.filter(l => l !== lot);
    state.removedLot = lot;
    saveLots(); render(); return;
  }
  if (e.target.closest('#undoLot') && state.removedLot) {
    state.lots.push(state.removedLot); state.removedLot = null;
    saveLots(); render();
  }
});
$('#balanceBtn').addEventListener('click', () => setView('portfolio'));

// ---- Hover readout: a line under the mouse, a dot on the price, the exact price and date ----
function showHover(area, clientX) {
  const ch = state.chart, g = ch?.geom;
  if (!g) return;
  const rect = area.getBoundingClientRect();
  const plotW = g.w - g.pad.l - g.pad.r - 12;
  const mx = clientX - rect.left;
  if (mx < 0 || mx > g.w - g.pad.r + 8) { hideHover(area); return; }
  const i = Math.max(0, Math.min(g.n - 1, Math.round(((mx - g.pad.l) / plotW) * (g.n - 1))));
  const price = ch.vis.closes[i], px = g.x(i), py = g.y(price);
  const first = ch.series.closes[0], chg = (price / first - 1) * 100; // vs the start of the range
  const d = toDate(ch.vis.dates[i]);
  const date = ch.intraday
    ? `${fmtDay(d)}, ${fmtTime(d)}`
    : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

  const layer = area.querySelector('.hover-layer');
  const q = s => layer.querySelector(s);
  q('.hv-x').style.cssText = `left:${px}px;top:${g.pad.t}px;height:${g.h - g.pad.t - g.pad.b}px`;
  q('.hv-y').style.cssText = `top:${py}px;width:${g.w - g.pad.r + 4}px`;
  q('.hv-dot').style.cssText = `left:${px}px;top:${py}px`;
  const tag = q('.hv-tag');
  tag.textContent = fmtAxis(price);
  tag.style.top = py + 'px';
  q('.hv-price').textContent = '$' + fmtPrice(price);
  q('.hv-date').innerHTML = `${date}${i + ch.vis.offset ? ` · <span class="${chg >= 0 ? 'up' : 'down'}">${fmtPct(chg)}</span>` : ''}`;
  const tip = q('.hv-tip');
  const tw = tip.offsetWidth, flip = px + 16 + tw > g.w - g.pad.r;
  tip.style.left = (flip ? px - 16 - tw : px + 16) + 'px';
  tip.style.top = Math.max(0, Math.min(g.h - g.pad.b - tip.offsetHeight, py - tip.offsetHeight - 16)) + 'px';
  area.classList.add('hovering');
}
function hideHover(area) { area.classList.remove('hovering'); }

function zoomChart(area, clientX, factor) {
  const ch = state.chart, g = ch?.geom;
  if (!g) return;
  const n = ch.series.closes.length, { s, e } = ch.view, len = e - s;
  const minLen = Math.min(10, n - 1);
  const newLen = Math.max(minLen, Math.min(n - 1, len * factor));
  if (Math.abs(newLen - len) < 1e-6) return;
  const plotW = g.w - g.pad.l - g.pad.r - 12;
  const frac = Math.max(0, Math.min(1, (clientX - area.getBoundingClientRect().left - g.pad.l) / plotW));
  const anchor = s + frac * len; // the point under the mouse stays under the mouse
  const ns = Math.max(0, Math.min(n - 1 - newLen, anchor - frac * newLen));
  ch.view = { s: ns, e: ns + newLen };
  paintChart(); updateZoomUi(); showHover(area, clientX);
}
function resetZoom() {
  const ch = state.chart; if (!ch) return;
  ch.view = { s: 0, e: ch.series.closes.length - 1 };
  paintChart(); updateZoomUi();
}

$('#detail').addEventListener('wheel', e => {
  const area = e.target.closest('.chart-area');
  if (!area || !state.chart?.geom) return;
  e.preventDefault();
  const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; // lines to pixels
  zoomChart(area, e.clientX, Math.exp(Math.max(-300, Math.min(300, delta)) * 0.0015));
}, { passive: false });

let drag = null, pressX = null;
$('#detail').addEventListener('pointerdown', e => {
  const area = e.target.closest('.chart-area');
  if (area && e.button === 0) pressX = e.clientX;
  if (!area || e.button !== 0 || !isZoomed(state.chart)) return;
  drag = { area, x0: e.clientX, view: { ...state.chart.view }, id: e.pointerId };
  area.setPointerCapture(e.pointerId);
  area.classList.add('dragging');
});
$('#detail').addEventListener('pointermove', e => {
  const area = e.target.closest('.chart-area');
  if (drag && e.pointerId === drag.id) {
    const ch = state.chart, g = ch.geom, n = ch.series.closes.length;
    const len = drag.view.e - drag.view.s, plotW = g.w - g.pad.l - g.pad.r - 12;
    const shift = -((e.clientX - drag.x0) / plotW) * len;
    const ns = Math.max(0, Math.min(n - 1 - len, drag.view.s + shift));
    ch.view = { s: ns, e: ns + len };
    paintChart(); showHover(drag.area, e.clientX);
    return;
  }
  if (area) showHover(area, e.clientX);
});
const endDrag = e => {
  if (!drag || e.pointerId !== drag.id) return;
  drag.area.classList.remove('dragging');
  drag = null;
};
$('#detail').addEventListener('pointerup', endDrag);
$('#detail').addEventListener('pointercancel', endDrag);
$('#detail').addEventListener('dblclick', e => { if (e.target.closest('.chart-area')) resetZoom(); });
$('#detail').addEventListener('click', e => {
  if (e.target.closest('#zoomReset')) return resetZoom();
  if (e.target.closest('#pinClear')) { state.chart.pin = null; return renderPin(); }
  const area = e.target.closest('.chart-area');
  // a click, not the end of a drag
  if (area && pressX != null && Math.abs(e.clientX - pressX) < 5) pinAt(area, e.clientX);
  pressX = null;
});
$('#detail').addEventListener('pointerout', e => {
  const area = e.target.closest('.chart-area');
  if (area && !area.contains(e.relatedTarget)) hideHover(area);
});

// ---- Navigation events ----
function closeMenu() { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('open'); }
$('#menuBtn').addEventListener('click', () => { $('#sidebar').classList.add('open'); $('#scrim').classList.add('open'); });
$('#scrim').addEventListener('click', closeMenu);

$('#sidebar').addEventListener('click', e => {
  const cls = e.target.closest('.nav-item[data-class]');
  if (cls) {
    if (state.filter !== cls.dataset.class) state.listAnimAt = performance.now(); // cascade the new list
    state.filter = cls.dataset.class; syncAddForm();
  }
  else return;
  closeMenu();
  render();
});

function setView(view) {
  if (state.view === view) return;
  state.view = view;
  localStorage.setItem('listView', view);
  state.listAnimAt = performance.now();
  dropPreview(null);
  if (state.selected && !visibleAssets().some(a => keyOf(a) === state.selected)) { state.selected = null; state.detailKey = null; }
  render();
  if (view === 'suggested' && !state.scan.at && !state.scan.running) scanSuggestions();
}
$('#listSwitch').addEventListener('click', e => { const b = e.target.closest('.list-tab'); if (b) setView(b.dataset.view); });
$('#listSwitch').addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const i = VIEWS.indexOf(state.view);
  setView(VIEWS[(i + (e.key === 'ArrowRight' ? 1 : VIEWS.length - 1)) % VIEWS.length]);
  document.querySelector('.list-tab.active')?.focus();
});
$('#scanStatus').addEventListener('click', e => {
  if (!e.target.closest('#rescan')) return;
  SUGGEST_UNIVERSE.forEach(a => { if (!isSaved(keyOf(a)) && !lotsOf(keyOf(a)).length) delete state.results[keyOf(a)]; });
  scanSuggestions();
});

$('#crumbs').addEventListener('click', e => {
  const b = e.target.closest('[data-crumb]'); if (!b) return;
  if (b.dataset.crumb === 'markets') { state.filter = 'all'; syncAddForm(); }
  render();
});

// The star saves an asset to your watchlist, or takes it off
function toggleSaved(k) {
  if (isSaved(k)) {
    state.watchlist = state.watchlist.filter(a => keyOf(a) !== k);
    // gone from view if you were looking at your watchlist
    if (state.view === 'watchlist' && state.selected === k) { state.selected = null; state.detailKey = null; dropPreview(null); }
    state.starPop = null;
  } else {
    const t = assetByKey(k);
    const asset = { symbol: t.symbol, class: t.class };
    if (t.name) asset.name = t.name;
    if (t.id) asset.id = t.id;
    state.watchlist.push(asset);
    state.starPop = k;
  }
  saveWatchlist(); render();
  state.starPop = null;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-star]');
  if (!b) return;
  e.stopPropagation();
  toggleSaved(b.dataset.star);
}, true);

$('#assetList').addEventListener('click', e => {
  const item = e.target.closest('.item'); if (item) selectAsset(item.dataset.key);
});
$('#assetList').addEventListener('keydown', e => {
  const item = e.target.closest('.item');
  if (item && e.target === item && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectAsset(item.dataset.key); }
});

$('#detail').addEventListener('click', e => {
  if (e.target.closest('#closeDetail')) { closeDetail(); return; }
  const b = e.target.closest('.range'); if (!b) return;
  state.range = b.dataset.range;
  document.querySelectorAll('.range').forEach(x => {
    const on = x === b; x.classList.toggle('active', on); x.setAttribute('aria-pressed', on);
  });
  drawRange();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && state.selected && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input')) closeDetail();
});

const openAsset = k => { if (state.selected !== k) selectAsset(k); };

// ---- Search and add, with suggestions as you type ----
const ADD_PLACEHOLDER = {
  all: 'Search tickers or names to add', crypto: 'Search coins, e.g. DOGE or Solana',
  etf: 'Search ETFs, e.g. VTI or gold', stock: 'Search stocks, e.g. MSFT or Apple',
};
function syncAddForm() {
  const f = state.filter;
  $('#addSymbol').placeholder = ADD_PLACEHOLDER[f];
  if (document.activeElement === $('#addSymbol')) updateSuggestions();
}

const combo = { items: [], active: -1, query: '', timer: null };
const input = $('#addSymbol'), list = $('#suggestions');
const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function highlight(text, q) {
  const i = text.toUpperCase().indexOf(q.toUpperCase());
  if (!q || i < 0) return escapeHtml(text);
  return escapeHtml(text.slice(0, i)) + '<mark>' + escapeHtml(text.slice(i, i + q.length)) + '</mark>' + escapeHtml(text.slice(i + q.length));
}

function renderSuggestions(searching = false) {
  const q = combo.query;
  if (!q) { closeSuggestions(); return; }
  const inList = t => state.watchlist.some(a => keyOf(a) === keyOf(t));
  const firstCustom = combo.items.findIndex(t => t.custom);
  const rows = combo.items.map((t, i) => {
    const head = i === firstCustom
      ? `<li class="sug-note" role="presentation">${firstCustom ? 'Not what you meant?' : 'Not in the list.'} Add ${escapeHtml(t.symbol)} as</li>` : '';
    return head + `
    <li id="sug-${i}" role="option" class="sug ${t.custom ? 'custom' : ''} ${i === combo.active ? 'active' : ''}" aria-selected="${i === combo.active}" data-i="${i}">
      <span class="sym">${t.custom ? escapeHtml(t.symbol) : highlight(t.symbol, q)}</span>
      <span class="name">${t.custom ? { stock: 'A stock', etf: 'An ETF', crypto: 'A coin' }[t.class] : highlight(t.name, q)}</span>
      <span class="meta">${inList(t) ? 'In watchlist' : t.custom ? '' : CLASS_LABEL[t.class]}</span>
    </li>`;
  }).join('');
  const foot = searching ? '<li class="sug-note" role="presentation">Searching coins</li>' : '';
  list.innerHTML = rows + foot;
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  if (combo.active >= 0) input.setAttribute('aria-activedescendant', 'sug-' + combo.active);
  else input.removeAttribute('aria-activedescendant');
}

function closeSuggestions() {
  list.hidden = true; list.innerHTML = '';
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
  combo.items = []; combo.active = -1;
}

// Unknown ticker: offer it as each type the current market allows, so nothing has to be picked up front.
function withAddOptions(items) {
  const real = items.filter(t => !t.custom);
  const symbol = combo.query.toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  if (!symbol || symbol.length > 12) return real;
  // If something already starts with what was typed (symbol or a word of the name), that's the match.
  const q = combo.query.toUpperCase();
  if (real.some(t => t.symbol.startsWith(q) || t.name.toUpperCase().split(/[\s(]+/).some(w => w.startsWith(q)))) return real;
  const classes = state.filter === 'all' ? ['stock', 'etf', 'crypto'] : [state.filter];
  return real.concat(classes.map(c => ({ symbol, class: c, custom: true })));
}

function updateSuggestions() {
  combo.query = input.value.trim();
  const cls = state.filter;
  combo.items = withAddOptions(matchTickers(combo.query, cls));
  combo.active = combo.items.length ? 0 : -1;
  const wantCoins = (cls === 'all' || cls === 'crypto') && combo.query.length >= 2;
  renderSuggestions(wantCoins);
  clearTimeout(combo.timer);
  if (!wantCoins) return;
  const q = combo.query;
  combo.timer = setTimeout(async () => {
    let coins = [];
    try { coins = await searchCoins(q); } catch (e) { console.warn(e.message); }
    if (q !== combo.query) return; // typed on since
    const real = combo.items.filter(t => !t.custom);
    const seen = new Set(real.map(keyOf));
    const extra = coins.filter(c => !seen.has(keyOf(c)) && !real.some(t => t.id && t.id === c.id));
    combo.items = withAddOptions(real.concat(extra).slice(0, 10));
    if (combo.active < 0 && combo.items.length) combo.active = 0;
    renderSuggestions(false);
  }, 250);
}

async function addAsset(asset) {
  closeSuggestions();
  input.value = '';
  if (state.view !== 'watchlist') setView('watchlist');
  const k = keyOf(asset);
  if (isSaved(k)) { openAsset(k); return; }
  // open it to look at, without saving it: star it to keep it in your watchlist
  state.preview = asset;
  state.selected = k; state.detailKey = null;
  render();
  if (!state.results[k]) { await analyze(asset); if (state.selected === k) { state.detailKey = null; render(); } }
  if (window.matchMedia('(max-width: 900px)').matches) $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function addFromSuggestion(t) {
  const asset = { symbol: t.symbol, class: t.class };
  if (t.name && !t.custom) asset.name = t.name;
  if (t.id) asset.id = t.id;
  addAsset(asset);
}

input.addEventListener('input', updateSuggestions);
input.addEventListener('focus', () => { if (input.value.trim()) updateSuggestions(); });
input.addEventListener('blur', () => setTimeout(closeSuggestions, 120));
input.addEventListener('keydown', e => {
  if (list.hidden || !combo.items.length) { if (e.key === 'Escape') closeSuggestions(); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = combo.items.length;
    combo.active = (combo.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    renderSuggestions();
    $('#sug-' + combo.active)?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Escape') {
    closeSuggestions();
  } else if (e.key === 'Tab' && combo.active >= 0) {
    e.preventDefault();
    input.value = combo.items[combo.active].symbol;
  }
});
list.addEventListener('mousedown', e => e.preventDefault()); // keep focus in the input
list.addEventListener('click', e => {
  const li = e.target.closest('.sug'); if (li) addFromSuggestion(combo.items[+li.dataset.i]);
});

$('#addForm').addEventListener('submit', e => {
  e.preventDefault();
  if (!list.hidden && combo.active >= 0) { addFromSuggestion(combo.items[combo.active]); return; }
  const symbol = input.value.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, '');
  if (!symbol) return;
  const known = TICKERS.find(t => t.symbol === symbol && (state.filter === 'all' || t.class === state.filter));
  if (known) { addFromSuggestion(known); return; }
  updateSuggestions(); // let the person pick what kind of asset it is
});

// ---- Refresh and settings ----
$('#refreshBtn').addEventListener('click', () => {
  Object.keys(localStorage).filter(k => k.startsWith('px:')).forEach(k => localStorage.removeItem(k));
  state.results = {}; state.detailKey = null; state.scan.at = null;
  render();
  refreshAll();
  if (state.view === 'suggested') scanSuggestions();
});

document.addEventListener('click', e => { if (e.target.closest('[data-open-settings]')) $('#settingsBtn').click(); });
$('#settingsBtn').addEventListener('click', () => {
  closeMenu();
  $('#avKey').value = state.settings.avKey || '';
  $('#tdKey').value = state.settings.tdKey || '';
  $('#fhKey').value = state.settings.fhKey || '';
  $('#botUrl').value = state.settings.botUrl || '';
  $('#settings').showModal();
});
$('#settings').addEventListener('close', () => {
  if ($('#settings').returnValue !== 'save') return;
  const next = { tdKey: $('#tdKey').value.trim(), fhKey: $('#fhKey').value.trim(), avKey: $('#avKey').value.trim(), botUrl: $('#botUrl').value.trim() };
  // appearance applies right away; only reload prices when the data settings changed
  if (Object.keys(next).every(f => next[f] === (state.settings[f] || ''))) return;
  state.settings = next;
  localStorage.setItem('settings', JSON.stringify(state.settings));
  Object.keys(localStorage).filter(k => k.startsWith('px:eq:') || k.startsWith('px:intra:')).forEach(k => localStorage.removeItem(k));
  state.results = {}; state.detailKey = null;
  render();
  refreshAll();
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(paintChart, 120);
});

syncAddForm();
render();
refreshAll();
if (state.view === 'suggested') scanSuggestions();
