# SignalDesk

A dashboard for a crypto, ETF and stock signal bot. It loads price history, scores each asset
from −100 (strong sell) to +100 (strong buy), and shows a chart, the reasons behind the score, and a backtest.

> Signals come from past prices only. They are not financial advice.

## Run it

Open `index.html` in a browser, or serve the folder:

```powershell
python -m http.server 5500
```

then go to http://localhost:5500.

## Data

| Asset class | Source | Key needed |
|---|---|---|
| Crypto | CoinGecko (live, 180 days) | No |
| Stocks / ETFs | Alpha Vantage (live, ~100 days) | Free key, paste it in **Settings** |
| Anything that fails to load | Demo random-walk data, marked `demo` | — |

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
