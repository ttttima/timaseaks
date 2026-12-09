// TimaSeaks price API on Cloudflare Workers.
// Gives the public site real stock and ETF prices without putting any key in the website.
//
//   GET /api/ping
//   GET /api/chart?symbol=AAPL&range=1y&interval=1d    -> { closes, dates, source: 'live' }
//   GET /api/quotes?symbols=AAPL,SPY                   -> [{ symbol, price, time }]
//
// Same answers as server.py, so the site uses either one the same way.
// History comes from Twelve Data, latest prices from Finnhub; both fall back to Yahoo Finance.
// Keys are Worker secrets: TWELVE_DATA_KEY and FINNHUB_KEY. Answers are cached so many visitors
// share a few upstream requests and stay inside the free plans.

const SYMBOL = /^[A-Z0-9.\-=^]{1,15}$/;
const RANGES = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y']);
const INTERVALS = new Set(['5m', '15m', '1h', '1d']);
const TTL = { daily: 3600, intraday: 120, quote: 15 }; // seconds

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, cors);
    try {
      if (url.pathname === '/api/ping') return json({ ok: true, keys: { twelveData: !!env.TWELVE_DATA_KEY, finnhub: !!env.FINNHUB_KEY } }, 200, cors);

      // Does each key work? Reports only the provider's status message, never the key.
      if (url.pathname === '/api/check') {
        const out = {};
        if (env.TWELVE_DATA_KEY) {
          try {
            const j = await (await fetch(`https://api.twelvedata.com/time_series?symbol=AAPL&interval=1day&outputsize=2&apikey=${env.TWELVE_DATA_KEY}`)).json();
            out.twelveData = j.status === 'ok' ? 'works' : `${j.code || ''} ${j.message || 'error'}`.trim();          } catch (e) { out.twelveData = 'unreachable: ' + e.message; }
        }
        if (env.FINNHUB_KEY) {
          try {
            const res = await fetch(`https://finnhub.io/api/v1/quote?symbol=AAPL&token=${env.FINNHUB_KEY}`);
            const j = await res.json();
            out.finnhub = j.c > 0 ? 'works' : `${res.status} ${j.error || 'no price'}`;
          } catch (e) { out.finnhub = 'unreachable: ' + e.message; }
        }
        return json(out, 200, cors);
      }

      if (url.pathname === '/api/chart') {
        const symbol = (url.searchParams.get('symbol') || '').toUpperCase();
        const range = url.searchParams.get('range') || '1y';
        const interval = url.searchParams.get('interval') || '1d';
        if (!SYMBOL.test(symbol) || !RANGES.has(range) || !INTERVALS.has(interval)) return json({ error: 'Bad request' }, 400, cors);
        const data = await cached(ctx, `chart:${symbol}:${range}:${interval}`, interval === '1d' ? TTL.daily : TTL.intraday,
          () => chart(env, symbol, range, interval));
        return json(data, 200, cors);
      }

      if (url.pathname === '/api/quotes') {
        const symbols = (url.searchParams.get('symbols') || '').toUpperCase().split(',').filter(s => SYMBOL.test(s)).slice(0, 50);
        const quotes = await Promise.all(symbols.map(s =>
          cached(ctx, `quote:${s}`, TTL.quote, () => quote(env, s)).catch(() => null)));
        return json(quotes.filter(Boolean), 200, cors);
      }

      return json({ error: 'Not found' }, 404, cors);
    } catch (err) {
      return json({ error: String(err.message || err) }, 502, cors);
    }
  },
};

// ---- History ----
async function chart(env, symbol, range, interval) {
  let why = 'no Twelve Data key';
  if (env.TWELVE_DATA_KEY) {
    try { return { ...(await chartTwelveData(env.TWELVE_DATA_KEY, symbol, range, interval)), via: 'twelvedata' }; }
    catch (e) { why = e.message; }
  }
  return { ...(await chartYahoo(symbol, range, interval)), via: 'yahoo', why };
}

const tdSymbol = s => (s.endsWith('-USD') ? s.replace('-USD', '/USD') : s); // BTC-USD -> BTC/USD
async function chartTwelveData(key, symbol, range, interval) {
  const daily = interval === '1d';
  const days = { '1d': 1, '5d': 5, '1mo': 22, '3mo': 64, '6mo': 128, '1y': 260, '2y': 520, '5y': 1300 }[range];
  const perDay = { '5m': 78, '15m': 26, '1h': 7, '1d': 1 }[interval];
  const params = new URLSearchParams({
    symbol: tdSymbol(symbol),
    interval: { '5m': '5min', '15m': '15min', '1h': '1h', '1d': '1day' }[interval],
    outputsize: String(Math.min(5000, Math.ceil(days * perDay * (daily ? 1.45 : 1.1)))), // crypto trades every day
    timezone: daily ? 'Exchange' : 'UTC',
    apikey: key,
  });
  const res = await fetch('https://api.twelvedata.com/time_series?' + params);
  const j = await res.json();
  if (j.status === 'error' || !Array.isArray(j.values) || !j.values.length) throw new Error('Twelve Data: ' + (j.message || res.status));
  const rows = j.values.slice().reverse();
  return {
    closes: rows.map(v => +v.close),
    dates: rows.map(v => (daily ? v.datetime.slice(0, 10) : new Date(v.datetime.replace(' ', 'T') + 'Z').toISOString().replace('.000', ''))),
    source: 'live',
  };
}

async function chartYahoo(symbol, range, interval) {
  const r = await yahoo(symbol, range, interval === '1h' ? '60m' : interval);
  const offset = r.meta.gmtoffset || 0, closes = r.indicators?.quote?.[0]?.close || [];
  const out = { closes: [], dates: [], source: 'live' };
  (r.timestamp || []).forEach((ts, i) => {
    if (closes[i] == null) return;
    out.closes.push(+closes[i].toFixed(4));
    out.dates.push(interval === '1d'
      ? new Date((ts + offset) * 1000).toISOString().slice(0, 10)
      : new Date(ts * 1000).toISOString().replace('.000', ''));
  });
  if (!out.closes.length) throw new Error('No data');
  return out;
}

// ---- Latest price ----
async function quote(env, symbol) {
  if (env.FINNHUB_KEY && !symbol.endsWith('-USD')) {
    try {
      const res = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${env.FINNHUB_KEY}`);
      const q = await res.json();
      if (q.c > 0) return { symbol, price: q.c, time: (q.t || Date.now() / 1000) * 1000 };
    } catch (_) { /* fall back */ }
  }
  const m = (await yahoo(symbol, '1d', '1m')).meta;
  return { symbol, price: m.regularMarketPrice, time: m.regularMarketTime * 1000 };
}

async function yahoo(symbol, range, interval) {
  const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`,
    { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } });
  if (!res.ok) throw new Error('Yahoo ' + res.status);
  const r = (await res.json())?.chart?.result?.[0];
  if (!r) throw new Error('Yahoo: no data');
  return r;
}

// ---- Helpers ----
// Cloudflare's edge cache, shared by every visitor near the same data center.
async function cached(ctx, id, ttl, make) {
  const cache = caches.default, key = new Request('https://cache.timaseaks/' + encodeURIComponent(id));
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const data = await make();
  ctx.waitUntil(cache.put(key, new Response(JSON.stringify(data), { headers: { 'Cache-Control': `max-age=${ttl}` } })));
  return data;
}

// Only your site may use the API, so other pages can't spend your free requests.
function corsHeaders(request, env) {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const origin = request.headers.get('Origin') || '';
  const ok = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0] || '',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
