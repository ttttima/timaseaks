// The built-in prediction model. Replace `predict` (or set a bot endpoint in Settings) to use your own bot.
// predict(closes) -> { score: -100..100, signal: 'BUY'|'HOLD'|'SELL', reasons: [{label, points}], indicators }

function sma(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

function rsi(values, n = 14) {
  const out = new Array(values.length).fill(null);
  let gain = 0, loss = 0;
  for (let i = 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    const g = Math.max(d, 0), l = Math.max(-d, 0);
    if (i <= n) {
      gain += g; loss += l;
      if (i === n) { gain /= n; loss /= n; out[i] = 100 - 100 / (1 + gain / (loss || 1e-9)); }
    } else {
      gain = (gain * (n - 1) + g) / n;
      loss = (loss * (n - 1) + l) / n;
      out[i] = 100 - 100 / (1 + gain / (loss || 1e-9));
    }
  }
  return out;
}

function pctChange(values, lookback) {
  const i = values.length - 1;
  if (i - lookback < 0) return 0;
  return (values[i] / values[i - lookback] - 1) * 100;
}

function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

function predict(closes) {
  const s20 = sma(closes, 20), s50 = sma(closes, 50), r = rsi(closes, 14);
  const last = closes.length - 1;
  const price = closes[last], fast = s20[last], slow = s50[last], rsiNow = r[last];
  const mom = pctChange(closes, 30);
  const reasons = [];

  // 1. Trend: fast average vs slow average (±35)
  const gap = (fast / slow - 1) * 100;
  const trendPts = Math.round(clamp(gap * 8, -35, 35));
  reasons.push({ label: `20-day average is ${Math.abs(gap).toFixed(1)}% ${gap >= 0 ? "above" : "below"} the 50-day`, points: trendPts, key: 'trend', max: 35 });

  // 2. Price vs 50-day average (±20)
  const dist = (price / slow - 1) * 100;
  const posPts = Math.round(clamp(dist * 3, -20, 20));
  reasons.push({ label: `Price is ${Math.abs(dist).toFixed(1)}% ${dist >= 0 ? 'above' : 'below'} its 50-day average`, points: posPts, key: 'position', max: 20 });

  // 3. RSI: oversold is bullish, overbought is bearish (±25)
  let rsiPts = 0, rsiNote = 'neutral';
  if (rsiNow < 30) { rsiPts = Math.round((30 - rsiNow) * 1.25 + 10); rsiNote = 'oversold'; }
  else if (rsiNow > 70) { rsiPts = -Math.round((rsiNow - 70) * 1.25 + 10); rsiNote = 'overbought'; }
  rsiPts = clamp(rsiPts, -25, 25);
  reasons.push({ label: `RSI 14 is ${rsiNow.toFixed(0)}, ${rsiNote}`, points: rsiPts, key: 'rsi', max: 25 });

  // 4. 30-day momentum (±20)
  const momPts = Math.round(clamp(mom * 1.2, -20, 20));
  reasons.push({ label: `30-day momentum ${mom >= 0 ? '+' : ''}${mom.toFixed(1)}%`, points: momPts, key: 'momentum', max: 20 });

  const score = clamp(trendPts + posPts + rsiPts + momPts, -100, 100);
  const signal = score >= 25 ? 'BUY' : score <= -25 ? 'SELL' : 'HOLD';

  return { score, signal, reasons, indicators: { sma20: s20, sma50: s50, rsi: r }, momentum: mom };
}

// Honest check: how would "hold only while 20d > 50d" have done vs. simply holding?
function backtest(closes) {
  const s20 = sma(closes, 20), s50 = sma(closes, 50);
  let strat = 1, trades = 0, inMarket = false;
  for (let i = 50; i < closes.length; i++) {
    if (inMarket) strat *= closes[i] / closes[i - 1];
    const want = s20[i] > s50[i];
    if (want !== inMarket) { trades++; inMarket = want; }
  }
  const hold = closes[closes.length - 1] / closes[50];
  return { strategy: (strat - 1) * 100, buyHold: (hold - 1) * 100, trades, days: closes.length - 50 };
}

// Optional: ask an external bot instead of the built-in model.
async function predictWithBot(url, asset, history) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbol: asset.symbol, class: asset.class, dates: history.dates, closes: history.closes }),
  });
  if (!res.ok) throw new Error('Bot returned ' + res.status);
  const bot = await res.json();
  const base = predict(history.closes); // keep indicators for the chart
  return {
    ...base,
    score: clamp(Math.round(bot.score ?? base.score), -100, 100),
    signal: bot.signal || base.signal,
    reasons: bot.reasons || [{ label: 'Signal from your bot', points: bot.score ?? 0 }],
    fromBot: true,
  };
}
