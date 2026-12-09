const DEFAULT_WATCHLIST = [
  { symbol: 'BTC', class: 'crypto' }, { symbol: 'ETH', class: 'crypto' }, { symbol: 'SOL', class: 'crypto' },
  { symbol: 'SPY', class: 'etf' }, { symbol: 'QQQ', class: 'etf' }, { symbol: 'GLD', class: 'etf' },
  { symbol: 'AAPL', class: 'stock' }, { symbol: 'NVDA', class: 'stock' }, { symbol: 'TSLA', class: 'stock' },
];
const CLASS_LABEL = { crypto: 'Crypto', etf: 'ETF', stock: 'Stock' };
const MARKET_TITLE = { all: 'All markets', crypto: 'Crypto', etf: 'ETFs', stock: 'Stocks' };
const LIST_TITLE = { watchlist: 'My watchlist', suggested: 'Suggested by bot', portfolio: 'My portfolio' };
const VIEWS = ['watchlist', 'suggested', 'portfolio'];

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
  view: ['suggested', 'portfolio'].includes(localStorage.getItem('listView')) ? localStorage.getItem('listView') : 'watchlist',
  // Every buy you record: { id, symbol, class, name, coinId, qty, price, date }
  lots: JSON.parse(localStorage.getItem('holdings') || '[]'),
  removedLot: null,     // the last buy you removed, so it can be undone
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
const fmtMoney = v => '$' + (Math.abs(v) >= 1 || v === 0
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
  const assets = [...state.watchlist, ...heldAssets()].filter(a => !seen.has(keyOf(a)) && seen.add(keyOf(a)));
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
        const cacheKey = asset.class === 'crypto' ? 'px:crypto:365:' + (asset.id || asset.symbol.toLowerCase()) : 'px:eq:' + asset.symbol;
        const fetches = (asset.class === 'crypto' || state.settings.avKey) && !cacheGet(cacheKey, CACHE_MINUTES[asset.class]);
        try { await analyze(asset); } catch (e) { console.error(asset.symbol, e); }
        if (fetches) await pause(asset.class === 'crypto' ? 2500 : 12500); // CoinGecko ~30/min, Alpha Vantage 5/min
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
const assetByKey = k => state.watchlist.find(a => keyOf(a) === k) || SUGGEST_UNIVERSE.find(a => keyOf(a) === k) || heldAssets().find(a => keyOf(a) === k);
const suggestions = () => SUGGEST_UNIVERSE.filter(a => (state.results[keyOf(a)]?.pred.score ?? -Infinity) >= SUGGEST_MIN);
const baseAssets = () => (state.view === 'suggested' ? suggestions() : state.view === 'portfolio' ? heldAssets() : state.watchlist);
function visibleAssets() {
  const scoreOf = a => state.results[keyOf(a)]?.pred.score ?? -Infinity;
  const valueOf = a => position(lotsOf(keyOf(a))).value ?? -Infinity;
  return baseAssets()
    .filter(inClass)
    // your biggest holding first; otherwise strongest buy at the top, strongest sell at the bottom
    .sort(state.view === 'portfolio' ? (a, b) => valueOf(b) - valueOf(a) : (a, b) => scoreOf(b) - scoreOf(a));
}

function render() {
  renderNav();
  renderHeader();

  $('#assetList').innerHTML = visibleAssets().map((a, i) => {
    const k = keyOf(a), r = state.results[k], m = rowMotion(i);
    const rm = r ? ratingMotion(k, ratingOf(r.pred.score).key) : null;
    return `<li class="item${m.cls}${state.view === 'portfolio' ? ' holding' : ''} ${state.selected === k ? 'selected' : ''}" style="${m.style}" data-key="${k}" tabindex="0" role="button"
        aria-expanded="${state.selected === k}" aria-label="${a.symbol}, ${r ? ratingOf(r.pred.score).label : 'loading'}">
      <div class="item-main">
        <div><span class="sym">${a.symbol}</span>${r ? demoTag(r) : ''}${r?.pred.fromBot ? '<span class="tag">bot</span>' : ''}</div>
        <div class="sub">${state.view === 'portfolio' ? holdingSub(a) : nameOf(a)}</div>
      </div>
      ${state.view === 'portfolio' ? holdingValue(a) : ''}
      ${r ? ratingHtml(r.pred.score, rm) : '<span class="rating loading">Loading</span>'}
      ${state.view === 'portfolio' ? '' : starBtn(a)}
    </li>`;
  }).join('') || `<li class="list-empty">${emptyText()}</li>`;
  renderListHead();
  renderBalance();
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
  if (open && state.detailKey !== state.selected) renderDetail();
}

function holdingSub(a) {
  const pos = position(lotsOf(keyOf(a)));
  return `${fmtQty(pos.qty)} ${unitsOf(a, pos.qty)}`;
}
function holdingValue(a) {
  const pos = position(lotsOf(keyOf(a)));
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

function starBtn(a) {
  const k = keyOf(a), saved = isSaved(k), pop = state.starPop === k ? ' pop' : '';
  return `<button class="icon-btn star-btn${saved ? ' saved' : ''}${pop}" data-star="${k}" aria-pressed="${saved}"
    aria-label="${saved ? `Remove ${a.symbol} from your watchlist` : `Save ${a.symbol} to your watchlist`}"
    title="${saved ? 'Saved to your watchlist' : 'Save to your watchlist'}">${ICON_STAR}</button>`;
}

function emptyText() {
  if (state.view === 'watchlist') return 'Nothing saved here yet. Search above, or save one from Suggested by bot';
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
      : `${things} you saved, rated from strong sell to strong buy. Select one to see why`;
}

function selectAsset(k) {
  state.selected = state.selected === k ? null : k; // clicking the open one closes it
  state.detailKey = null;
  render();
  if (state.selected && window.matchMedia('(max-width: 900px)').matches) {
    $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
function closeDetail() {
  const k = state.selected;
  state.selected = null; state.detailKey = null;
  render();
  document.querySelector(`.item[data-key="${k}"]`)?.focus();
}

// ---- Detail on the right ----
function renderDetail() {
  const r = state.results[state.selected];
  const asset = assetByKey(state.selected);
  if (!r || !asset) { $('#detail').innerHTML = '<div class="empty">Loading</div>'; return; }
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
        <div class="sub">${nameOf(asset)} · ${CLASS_LABEL[asset.class]} · ${source}, close ${lastDate}</div>
      </div>
      <div class="detail-price">
        <div class="big-price" id="bigPrice">$${fmtPrice(price)}</div>
        <div class="sub num ${dayChg >= 0 ? 'up' : 'down'}">${fmtPct(dayChg)} vs previous close</div>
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
    <div class="chart-area">
      <canvas id="priceChart" class="chart"></canvas>
      <div class="hover-layer" aria-hidden="true">
        <div class="hv-x"></div><div class="hv-y"></div><div class="hv-dot"></div>
        <div class="hv-tag"></div>
        <div class="hv-tip"><div class="hv-price"></div><div class="hv-date"></div></div>
      </div>
      <div class="chart-loading" id="chartLoading" hidden>Loading prices</div>
    </div>
    <div id="rsiBlock">
      <div class="legend" style="margin-top:20px"><span>RSI 14, overbought above 70, oversold below 30</span></div>
      <canvas id="rsiChart" class="chart"></canvas>
    </div>

    <section class="position" aria-labelledby="positionTitle">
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

  state.chart = { series, ind, rsiVals, intraday, view: { s: 0, e: series.closes.length - 1 } };
  paintChart();
  replay($('#priceChart'), 'reveal');
  if (rsiVals) replay($('#rsiChart'), 'reveal');
  replay($('#rangeChange'), 'swap');

  const c = series.closes, chg = (c.at(-1) / c[0] - 1) * 100;
  const days = Math.round((toDate(series.dates.at(-1)) - toDate(series.dates[0])) / 86400000);
  const when = range === 'all' ? `over ${days} days of history` : RANGE_TEXT[range];
  $('#rangeChange').innerHTML = `<b class="${chg >= 0 ? 'up' : 'down'}">${fmtPct(chg)}</b> ${when}${series.source === 'demo' && intraday ? ' · demo data' : ''}`;
  $('#rsiBlock').hidden = !rsiVals;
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
    + `<span class="zoom-hint">${zoomed ? 'Drag to move, double-click to reset' : 'Scroll on the chart to zoom'}</span>`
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
  if (ch.rsiVals) drawRsiChart($('#rsiChart'), ch.rsiVals.slice(a, b + 1));
}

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

let drag = null;
$('#detail').addEventListener('pointerdown', e => {
  const area = e.target.closest('.chart-area');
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
$('#detail').addEventListener('click', e => { if (e.target.closest('#zoomReset')) resetZoom(); });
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
    if (state.view === 'watchlist' && state.selected === k) { state.selected = null; state.detailKey = null; }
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
  if (state.watchlist.some(a => keyOf(a) === keyOf(asset))) { openAsset(keyOf(asset)); return; }
  state.watchlist.push(asset); saveWatchlist();
  render();
  await analyze(asset);
  openAsset(keyOf(asset));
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

$('#settingsBtn').addEventListener('click', () => {
  closeMenu();
  $('#avKey').value = state.settings.avKey || '';
  $('#botUrl').value = state.settings.botUrl || '';
  $('#settings').showModal();
});
$('#settings').addEventListener('close', () => {
  if ($('#settings').returnValue !== 'save') return;
  state.settings = { avKey: $('#avKey').value.trim(), botUrl: $('#botUrl').value.trim() };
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
