// Price data layer. Every loader returns { closes: number[], dates: string[], source: 'live' | 'demo' }.

const COINGECKO_IDS = {
  BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', XRP: 'ripple', ADA: 'cardano',
  DOGE: 'dogecoin', BNB: 'binancecoin', AVAX: 'avalanche-2', DOT: 'polkadot',
  LINK: 'chainlink', LTC: 'litecoin', MATIC: 'matic-network', TRX: 'tron', TON: 'the-open-network',
};

const ASSET_NAMES = {
  BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', XRP: 'XRP', DOGE: 'Dogecoin', ADA: 'Cardano',
  SPY: 'SPDR S&P 500 ETF', QQQ: 'Invesco QQQ (Nasdaq-100)', VTI: 'Vanguard Total Market ETF',
  GLD: 'SPDR Gold Shares', IWM: 'iShares Russell 2000 ETF',
  AAPL: 'Apple', MSFT: 'Microsoft', NVDA: 'NVIDIA', TSLA: 'Tesla', AMZN: 'Amazon', GOOGL: 'Alphabet',
};

const CACHE_MINUTES = { crypto: 10, etf: 12 * 60, stock: 12 * 60 };

function cacheGet(key, maxMinutes) {
  try {
    const hit = JSON.parse(localStorage.getItem(key));
    if (hit && Date.now() - hit.t < maxMinutes * 60000) return hit.v;
  } catch (_) {}
  return null;
}
function cacheSet(key, v) {
  try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch (_) {}
}

// ---- Demo data: deterministic random walk per symbol so the page works offline ----
function seededRandom(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function demoHistory(symbol, assetClass, days = 365) {
  const rand = seededRandom(symbol + assetClass);
  const vol = assetClass === 'crypto' ? 0.035 : assetClass === 'etf' ? 0.009 : 0.018;
  const drift = (rand() - 0.45) * 0.004;
  let price = assetClass === 'crypto' ? 1 + rand() * 900 : 40 + rand() * 500;
  const closes = [], dates = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    // Box–Muller for a normal shock, plus a slow regime wave so trends appear
    const z = Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(2 * Math.PI * rand());
    const wave = Math.sin((days - i) / (20 + rand() * 4)) * vol * 0.25;
    price *= Math.exp(drift + wave + z * vol);
    closes.push(+price.toFixed(price < 2 ? 4 : 2));
    const d = new Date(today); d.setDate(d.getDate() - i);
    dates.push(d.toISOString().slice(0, 10));
  }
  return { closes, dates, source: 'demo' };
}

// ---- Live loaders ----
async function loadCrypto(symbol, coinId) {
  const id = coinId || COINGECKO_IDS[symbol] || symbol.toLowerCase();
  const key = 'px:crypto:365:' + id;
  const cached = cacheGet(key, CACHE_MINUTES.crypto);
  if (cached) return cached;
  const url = `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=365&interval=daily`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('CoinGecko ' + res.status);
  const json = await res.json();
  if (!json.prices || json.prices.length < 60) throw new Error('Not enough history');
  const out = {
    closes: json.prices.map(p => p[1]),
    dates: json.prices.map(p => new Date(p[0]).toISOString().slice(0, 10)),
    source: 'live',
  };
  cacheSet(key, out);
  return out;
}

async function loadEquity(symbol, assetClass, apiKey) {
  const key = 'px:eq:' + symbol;
  const cached = cacheGet(key, CACHE_MINUTES[assetClass]);
  if (cached) return cached;
  const url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&outputsize=compact&symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  const json = await res.json();
  const series = json['Time Series (Daily)'];
  if (!series) throw new Error(json.Note || json.Information || json['Error Message'] || 'No data');
  const dates = Object.keys(series).sort();
  const out = { closes: dates.map(d => +series[d]['4. close']), dates, source: 'live' };
  cacheSet(key, out);
  return out;
}

// ---- Coinbase: real crypto candles with no key (up to 300 per request) ----
async function coinbaseCandles(symbol, granularity) {
  const res = await fetch(`https://api.exchange.coinbase.com/products/${encodeURIComponent(symbol)}-USD/candles?granularity=${granularity}`);
  if (!res.ok) throw new Error('Coinbase ' + res.status);
  const rows = await res.json(); // [time, low, high, open, close, volume], newest first
  if (!Array.isArray(rows) || !rows.length) throw new Error('Coinbase: no data');
  return rows.slice().reverse();
}
async function loadCryptoCoinbase(symbol) {
  const key = 'px:crypto:365:' + symbol.toLowerCase();
  const cached = cacheGet(key, CACHE_MINUTES.crypto);
  if (cached) return cached;
  const rows = await coinbaseCandles(symbol, 86400);
  if (rows.length < 60) throw new Error('Not enough history');
  const out = { closes: rows.map(r => r[4]), dates: rows.map(r => new Date(r[0] * 1000).toISOString().slice(0, 10)), source: 'live' };
  cacheSet(key, out);
  return out;
}
async function loadCryptoIntradayCoinbase(asset, range) {
  const rows = await coinbaseCandles(asset.symbol, range === '1d' ? 300 : 3600);
  const from = Date.now() / 1000 - (range === '1d' ? 1 : 5) * 86400;
  const keep = rows.filter(r => r[0] >= from);
  if (keep.length < 10) throw new Error('Not enough intraday data');
  return { closes: keep.map(r => r[4]), dates: keep.map(r => new Date(r[0] * 1000).toISOString()), source: 'live' };
}

// ---- server.py: real Yahoo Finance prices with no key, when the site runs through it ----
// Real stock prices with no key in the browser: server.py on this computer, or the Cloudflare Worker
// (PRICE_API in js/config.js) on the public site. Whichever answers first is used.
let serverAvailable = false, apiBase = '';
const serverReady = (async () => {
  const bases = [];
  if (location.protocol.startsWith('http')) bases.push('');
  if (typeof PRICE_API === 'string' && PRICE_API) bases.push(PRICE_API.replace(/\/$/, ''));
  for (const base of bases) {
    try {
      const j = await (await fetch(base + '/api/ping')).json();
      if (j?.ok) { apiBase = base; return (serverAvailable = true); }
    } catch (_) { /* not there: try the next one */ }
  }
  return false;
})();

async function serverChart(symbol, range, interval) {
  const res = await fetch(`${apiBase}/api/chart?symbol=${encodeURIComponent(symbol)}&range=${range}&interval=${interval}`);
  const json = await res.json();
  if (!res.ok || json.error || !json.closes?.length) throw new Error('server.py: ' + (json.error || res.status));
  return json;
}
async function loadEquityServer(symbol, assetClass) {
  const key = 'px:eq:' + symbol;
  const cached = cacheGet(key, 10);
  if (cached) return cached;
  const out = await serverChart(symbol, '1y', '1d');
  if (out.closes.length < 60) throw new Error('Not enough history');
  cacheSet(key, out);
  return out;
}
async function loadEquityIntradayServer(asset, range) {
  const out = await serverChart(asset.symbol, range, range === '1d' ? '5m' : '15m');
  if (range === '5d') return out;
  // 1D: only the latest trading day
  const day = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const last = day(out.dates.at(-1));
  const keep = out.dates.map(d => day(d) === last);
  return { closes: out.closes.filter((_, i) => keep[i]), dates: out.dates.filter((_, i) => keep[i]), source: 'live' };
}

// ---- Twelve Data: real daily and intraday stock and ETF prices (free key, 8 requests a minute) ----
const tdCalls = [];
async function tdFetch(params, apiKey) {
  // stay under the free plan's 8 requests per minute: wait for a slot instead of getting refused
  for (;;) {
    while (tdCalls.length && Date.now() - tdCalls[0] > 61000) tdCalls.shift();
    if (tdCalls.length < 8) break;
    await new Promise(r => setTimeout(r, 61000 - (Date.now() - tdCalls[0]) + 50));
  }
  tdCalls.push(Date.now());
  const qs = new URLSearchParams({ ...params, apikey: apiKey });
  const res = await fetch('https://api.twelvedata.com/time_series?' + qs);
  const json = await res.json();
  if (json.status === 'error' || !json.values) throw new Error('Twelve Data: ' + (json.message || res.status));
  return json.values.slice().reverse(); // oldest first
}

async function loadEquityTD(symbol, assetClass, apiKey) {
  const key = 'px:eq:' + symbol;
  const cached = cacheGet(key, CACHE_MINUTES[assetClass]);
  if (cached) return cached;
  const values = await tdFetch({ symbol, interval: '1day', outputsize: 365 }, apiKey);
  if (values.length < 60) throw new Error('Not enough history');
  const out = { closes: values.map(v => +v.close), dates: values.map(v => v.datetime.slice(0, 10)), source: 'live' };
  cacheSet(key, out);
  return out;
}

async function loadEquityIntradayTD(asset, range, apiKey) {
  const key = `px:intra:${range}:eq:${asset.symbol}`;
  const cached = cacheGet(key, 5);
  if (cached) return cached;
  const cfg = range === '1d' ? { interval: '5min', outputsize: 200, keep: 1 } : { interval: '1h', outputsize: 60, keep: 5 };
  let values = await tdFetch({ symbol: asset.symbol, interval: cfg.interval, outputsize: cfg.outputsize, timezone: 'UTC' }, apiKey);
  const day = v => new Date(v.datetime.replace(' ', 'T') + 'Z').toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const days = [...new Set(values.map(day))].slice(-cfg.keep);
  values = values.filter(v => days.includes(day(v)));
  const out = {
    closes: values.map(v => +v.close),
    dates: values.map(v => new Date(v.datetime.replace(' ', 'T') + 'Z').toISOString()),
    source: 'live',
  };
  cacheSet(key, out);
  return out;
}

async function loadHistory(asset, settings) {
  try {
    if (asset.class === 'crypto') {
      // Coinbase first (exact coin, no key), then Yahoo through server.py, then CoinGecko, which rate-limits often
      try { return await loadCryptoCoinbase(asset.symbol); } catch (e) { console.warn(asset.symbol, e.message); }
      if (await serverReady) try { return await loadEquityServer(asset.symbol + '-USD', 'crypto'); } catch (e) { console.warn(asset.symbol, e.message); }
      return await loadCrypto(asset.symbol, asset.id);
    }
    if (await serverReady) return await loadEquityServer(asset.symbol, asset.class);
    if (settings.tdKey) return await loadEquityTD(asset.symbol, asset.class, settings.tdKey);
    if (settings.avKey) return await loadEquity(asset.symbol, asset.class, settings.avKey);
  } catch (err) {
    console.warn(`Live data failed for ${asset.symbol}, using demo data:`, err.message);
  }
  return demoHistory(asset.symbol, asset.class);
}

// ---- Intraday prices for the 1D and 5D chart ranges ----
// Returns { closes, dates: ISO timestamps, source }. The signal model always uses daily closes.

const INTRADAY = {
  '1d': { cgDays: 1, avInterval: '5min', minutes: 5, keep: 1 },
  '5d': { cgDays: 5, avInterval: '60min', minutes: 60, keep: 5 },
};

async function loadCryptoIntraday(asset, range) {
  const id = asset.id || COINGECKO_IDS[asset.symbol] || asset.symbol.toLowerCase();
  const key = `px:intra:${range}:${id}`;
  const cached = cacheGet(key, 5);
  if (cached) return cached;
  const url = `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${INTRADAY[range].cgDays}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('CoinGecko ' + res.status);
  const json = await res.json();
  if (!json.prices || json.prices.length < 10) throw new Error('Not enough intraday data');
  const out = {
    closes: json.prices.map(p => p[1]),
    dates: json.prices.map(p => new Date(p[0]).toISOString()),
    source: 'live',
  };
  cacheSet(key, out);
  return out;
}

async function loadEquityIntraday(asset, range, apiKey) {
  const cfg = INTRADAY[range];
  const key = `px:intra:${range}:eq:${asset.symbol}`;
  const cached = cacheGet(key, 15);
  if (cached) return cached;
  const url = `https://www.alphavantage.co/query?function=TIME_SERIES_INTRADAY&interval=${cfg.avInterval}&outputsize=compact&symbol=${encodeURIComponent(asset.symbol)}&apikey=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  const json = await res.json();
  const series = json[`Time Series (${cfg.avInterval})`];
  if (!series) throw new Error(json.Note || json.Information || json['Error Message'] || 'No data');
  let stamps = Object.keys(series).sort();
  // Keep the last N trading days present in the data.
  const days = [...new Set(stamps.map(s => s.slice(0, 10)))].slice(-cfg.keep);
  stamps = stamps.filter(s => days.includes(s.slice(0, 10)));
  const out = {
    closes: stamps.map(s => +series[s]['4. close']),
    dates: stamps.map(s => s.replace(' ', 'T')),
    source: 'live',
  };
  cacheSet(key, out);
  return out;
}

// Demo intraday walk from the close N days back to the latest close, so the views agree.
function demoIntraday(asset, range, dailyCloses) {
  const lastClose = dailyCloses.at(-1);
  const startClose = dailyCloses.at(-1 - INTRADAY[range].keep) ?? lastClose;
  const cfg = INTRADAY[range];
  const crypto = asset.class === 'crypto';
  const rand = seededRandom(asset.symbol + range + new Date().toISOString().slice(0, 10));
  const dailyVol = crypto ? 0.035 : asset.class === 'etf' ? 0.009 : 0.018;
  const stamps = [];
  const now = new Date();
  if (crypto) {
    const n = Math.round((cfg.keep * 24 * 60) / cfg.minutes);
    for (let i = n; i >= 0; i--) stamps.push(new Date(now - i * cfg.minutes * 60000));
  } else {
    // US market hours, 9:30 to 16:00, on the most recent weekdays.
    const day = new Date(now); const days = [];
    while (days.length < cfg.keep) {
      if (day.getDay() !== 0 && day.getDay() !== 6) days.unshift(new Date(day));
      day.setDate(day.getDate() - 1);
    }
    days.forEach(d => {
      for (let m = 9 * 60 + 30; m <= 16 * 60; m += cfg.minutes) {
        const t = new Date(d); t.setHours(Math.floor(m / 60), m % 60, 0, 0); stamps.push(t);
      }
    });
  }
  const stepsPerDay = crypto ? (24 * 60) / cfg.minutes : 390 / cfg.minutes;
  const vol = dailyVol / Math.sqrt(stepsPerDay);
  // Random walk in log space, then tilted so it starts at startClose and ends at lastClose.
  const n = stamps.length, walk = [0];
  for (let i = 1; i < n; i++) {
    const z = Math.sqrt(-2 * Math.log(rand() + 1e-9)) * Math.cos(2 * Math.PI * rand());
    walk.push(walk[i - 1] + z * vol);
  }
  const from = Math.log(startClose), to = Math.log(lastClose), end = walk[n - 1];
  const closes = walk.map((w, i) => Math.exp(from + w - (end - (to - from)) * (i / (n - 1))));
  return { closes, dates: stamps.map(t => t.toISOString()), source: 'demo' };
}

async function loadIntraday(asset, range, settings, dailyCloses) {
  try {
    if (asset.class === 'crypto') {
      try { return await loadCryptoIntradayCoinbase(asset, range); } catch (e) { console.warn(asset.symbol, e.message); }
      return await loadCryptoIntraday(asset, range);
    }
    if (await serverReady) return await loadEquityIntradayServer(asset, range);
    if (settings.tdKey) return await loadEquityIntradayTD(asset, range, settings.tdKey);
    if (settings.avKey) return await loadEquityIntraday(asset, range, settings.avKey);
  } catch (err) {
    console.warn(`Live ${range} data failed for ${asset.symbol}, using demo data:`, err.message);
  }
  return demoIntraday(asset, range, dailyCloses);
}
