# TimaSeaks

A dashboard for a crypto, ETF and stock signal bot. It loads price history, scores each asset
from −100 (strong sell) to +100 (strong buy), and shows a chart, the reasons behind the score, and a backtest.

> Signals come from past prices only. They are not financial advice.

## Run it

Double-click `start.bat`. It starts the server and opens the site in your browser; close its window to stop it.
Or run it yourself:

```powershell
python server.py
```

then go to http://localhost:5500. The server also fetches real stock and ETF prices from Yahoo Finance,
which browsers can't reach directly, so stocks are real with no API key. Opening `index.html` directly or
using another static server still works, but stocks then need keys (below) or fall back to demo data.

## Data

| What | Source | Key |
|---|---|---|
| Crypto history | CoinGecko, daily, 365 days | None |
| Crypto live prices | Coinbase Exchange ticker stream | None |
| Stock and ETF history and live prices | Yahoo Finance through `server.py`, refreshed every 10 seconds | None |
| Stock and ETF history | Twelve Data, daily and intraday | Free key, paste it in **Settings** |
| Stock and ETF live prices | Finnhub trade stream, up to 50 symbols | Free key, paste it in **Settings** |
| Fallback for stock history | Alpha Vantage, 25 requests a day | Optional |
| Anything that fails to load | Demo random-walk data, marked `demo` | None |

Live prices replace today's close as they arrive, so ratings, charts, the 5-day lines and your balance follow the market.
Live stock prices only move while the US market trades; outside hours you see the last trade.

## Public site: the price Worker

`timaseaks.xyz` is static, so real stock prices come from a Cloudflare Worker in `worker/`,
at the address in `js/config.js`. It serves the same `/api/chart` and `/api/quotes` as `server.py`,
keeps the API keys secret, caches answers so visitors share requests, and only answers this site.

- Keys (Worker secrets): `TWELVE_DATA_KEY` for history, `FINNHUB_KEY` for latest prices.
  Without them it falls back to Yahoo Finance.
- Deploy after changing it: `cd worker` then `npx wrangler deploy`.

## Plug in your own bot

1. Start the example bot: `python bot/example_bot.py`
2. In the site, open **Settings** and set *Bot endpoint* to `http://localhost:8000/predict`.

The site POSTs:

```json
{ "symbol": "BTC", "class": "crypto", "dates": ["2026-06-12", "..."], "closes": [64000.1, "..."] }
```

Your bot answers:

```json
{ "score": 42, "signal": "BUY", "reasons": [{ "label": "why", "points": 42 }] }
```

`signal` is `BUY`, `HOLD` or `SELL`. If the bot is down, the built-in model in `js/strategy.js` is used.

## Files

- `js/data.js` – price loaders and caching
- `js/strategy.js` – built-in model (trend, RSI, momentum) and backtest
- `js/chart.js` – canvas charts
- `js/app.js` – page logic
- `bot/example_bot.py` – starter bot server
