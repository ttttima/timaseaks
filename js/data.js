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

async function loadHistory(asset, settings) {
  try {
    if (asset.class === 'crypto') return await loadCrypto(asset.symbol, asset.id);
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
    if (asset.class === 'crypto') return await loadCryptoIntraday(asset, range);
    if (settings.avKey) return await loadEquityIntraday(asset, range, settings.avKey);
  } catch (err) {
    console.warn(`Live ${range} data failed for ${asset.symbol}, using demo data:`, err.message);
  }
  return demoIntraday(asset, range, dailyCloses);
}
