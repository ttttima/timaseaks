// Live prices, pushed as they happen.
//   Crypto: Coinbase Exchange ticker stream, no key.
//   Stocks and ETFs: Finnhub trade stream (free key, up to 50 symbols), plus one quote each on start
//   so there is a current price even while the US market is closed.
// live.sync(assets, settings) says what to watch; onTick(key, price, timeMs) gets every new price.

const live = (() => {
  let onTick = () => {};
  const want = { crypto: new Set(), stock: new Set() };    // symbols we should be watching
  const subbed = { crypto: new Set(), stock: new Set() };  // symbols the open socket is watching
  const quoted = new Set();
  let cb = null, fh = null, fhKey = '', retry = { cb: 0, fh: 0 };
  const status = { crypto: 'off', stock: 'off' };

  // ---- Coinbase ----
  function openCoinbase() {
    if (cb || !want.crypto.size) return;
    status.crypto = 'connecting';
    cb = new WebSocket('wss://ws-feed.exchange.coinbase.com');
    cb.onopen = () => { retry.cb = 0; status.crypto = 'live'; subbed.crypto.clear(); syncCoinbase(); };
    cb.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.type === 'ticker' && m.price) onTick('crypto:' + m.product_id.replace(/-USD$/, ''), +m.price, Date.parse(m.time) || Date.now());
    };
    cb.onclose = () => { cb = null; status.crypto = 'off'; reconnect('cb', openCoinbase); };
  }
  function syncCoinbase() {
    if (!cb || cb.readyState !== 1) return openCoinbase();
    // one message per coin, so a coin Coinbase doesn't list can't break the others
    for (const s of want.crypto) if (!subbed.crypto.has(s)) {
      cb.send(JSON.stringify({ type: 'subscribe', product_ids: [s + '-USD'], channels: ['ticker'] })); subbed.crypto.add(s);
    }
    for (const s of subbed.crypto) if (!want.crypto.has(s)) {
      cb.send(JSON.stringify({ type: 'unsubscribe', product_ids: [s + '-USD'], channels: ['ticker'] })); subbed.crypto.delete(s);
    }
  }

  // ---- Finnhub ----
  function openFinnhub() {
    if (fh || !fhKey || !want.stock.size) return;
    status.stock = 'connecting';
    fh = new WebSocket('wss://ws.finnhub.io?token=' + encodeURIComponent(fhKey));
    fh.onopen = () => { retry.fh = 0; status.stock = 'live'; subbed.stock.clear(); syncFinnhub(); };
    fh.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.type !== 'trade') return;
      const last = {};
      for (const t of m.data) if (!last[t.s] || t.t >= last[t.s].t) last[t.s] = t; // newest trade per symbol
      for (const t of Object.values(last)) onTick('stock:' + t.s, t.p, t.t);
    };
    fh.onclose = () => { fh = null; status.stock = 'off'; if (fhKey) reconnect('fh', openFinnhub); };
  }
  function syncFinnhub() {
    if (!fhKey) return;
    if (!fh || fh.readyState !== 1) return openFinnhub();
    for (const s of want.stock) if (!subbed.stock.has(s)) { fh.send(JSON.stringify({ type: 'subscribe', symbol: s })); subbed.stock.add(s); }
    for (const s of subbed.stock) if (!want.stock.has(s)) { fh.send(JSON.stringify({ type: 'unsubscribe', symbol: s })); subbed.stock.delete(s); }
  }
  async function quoteOnce(symbol) {
    if (quoted.has(symbol)) return;
    quoted.add(symbol);
    try {
      const res = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${encodeURIComponent(fhKey)}`);
      const q = await res.json();
      if (q.c > 0) onTick('stock:' + symbol, q.c, (q.t || Date.now() / 1000) * 1000);
    } catch (_) { quoted.delete(symbol); }
  }

  // ---- server.py: poll the latest stock prices every 10s when there's no Finnhub key ----
  let pollTimer = null;
  async function poll() {
    pollTimer = null;
    if (fhKey || !want.stock.size) return;
    try {
      const res = await fetch(apiBase + '/api/quotes?symbols=' + [...want.stock].join(','));
      if (res.ok) { status.stock = 'live'; for (const q of await res.json()) onTick('stock:' + q.symbol, q.price, q.time); }
    } catch (_) { status.stock = 'off'; }
    pollTimer = setTimeout(poll, document.hidden ? 60000 : 10000);
  }
  function startPolling() {
    if (pollTimer || fhKey) return;
    serverReady.then(ok => { if (ok && !pollTimer) pollTimer = setTimeout(poll, 0); });
  }

  function reconnect(which, open) {
    const delay = Math.min(30000, 1000 * 2 ** retry[which]++); // 1s, 2s, 4s … up to 30s
    setTimeout(open, delay);
  }

  return {
    onTick(fn) { onTick = fn; },
    status,
    sync(assets, settings) {
      const c = new Set(), st = new Set();
      for (const a of assets) (a.class === 'crypto' ? c : st).add(a.symbol);
      want.crypto = c;
      want.stock = new Set([...st].slice(0, 50)); // the free Finnhub stream allows 50 symbols
      if ((settings.fhKey || '') !== fhKey) {   // key changed: start over
        fhKey = settings.fhKey || ''; quoted.clear();
        if (fh) { fh.onclose = null; fh.close(); fh = null; status.stock = 'off'; }
      }
      syncCoinbase();
      if (fhKey) { syncFinnhub(); want.stock.forEach(quoteOnce); } else startPolling();
    },
  };
})();
