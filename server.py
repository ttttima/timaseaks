"""Serve TimaSeaks with real stock and ETF prices, no API key needed.

    python server.py            then open http://localhost:5500

Browsers can't call Yahoo Finance directly (it blocks other websites), so this small server
fetches prices for the page:

    /api/chart?symbol=AAPL&range=1y&interval=1d   price history
    /api/quotes?symbols=AAPL,SPY                  latest price of each, for the live updates

Everything else is served as files from this folder. It listens on this computer only.
Yahoo's data is for personal use.
"""
import json
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = 5500
ROOT = Path(__file__).resolve().parent
YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart/'
SYMBOL = re.compile(r'^[A-Z0-9.\-=^]{1,15}$')
RANGES = {'1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', 'max'}
INTERVALS = {'1m', '2m', '5m', '15m', '30m', '60m', '1h', '1d'}

_cache = {}   # url -> (time, data)
_pool = ThreadPoolExecutor(max_workers=8)


def yahoo(symbol, rng, interval, max_age):
    url = f'{YAHOO}{urllib.parse.quote(symbol)}?range={rng}&interval={interval}&includePrePost=false'
    hit = _cache.get(url)
    if hit and time.time() - hit[0] < max_age:
        return hit[1]
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=10) as res:
        data = json.load(res)
    result = (data.get('chart') or {}).get('result')
    if not result:
        raise ValueError((data.get('chart') or {}).get('error') or 'No data')
    _cache[url] = (time.time(), result[0])
    return result[0]


def chart(symbol, rng, interval):
    r = yahoo(symbol, rng, interval, 600 if interval == '1d' else 30)
    offset = r['meta'].get('gmtoffset', 0)
    closes = (r.get('indicators', {}).get('quote') or [{}])[0].get('close') or []
    out = {'closes': [], 'dates': [], 'source': 'live'}
    for ts, c in zip(r.get('timestamp') or [], closes):
        if c is None:
            continue
        if interval == '1d':  # the trading day, in the exchange's own time zone
            day = datetime.fromtimestamp(ts + offset, tz=timezone.utc).strftime('%Y-%m-%d')
        else:
            day = datetime.fromtimestamp(ts, tz=timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        out['closes'].append(round(c, 4))
        out['dates'].append(day)
    # Yahoo's last daily bar can lag the live price; use the latest trade for today
    m = r['meta']
    if interval == '1d' and out['closes'] and m.get('regularMarketPrice') and m.get('regularMarketTime'):
        day = datetime.fromtimestamp(m['regularMarketTime'] + offset, tz=timezone.utc).strftime('%Y-%m-%d')
        if day == out['dates'][-1]:
            out['closes'][-1] = m['regularMarketPrice']
        elif day > out['dates'][-1]:
            out['closes'].append(m['regularMarketPrice'])
            out['dates'].append(day)
    return out


def quote(symbol):
    try:
        m = yahoo(symbol, '1d', '1m', 5)['meta']
        return {'symbol': symbol, 'price': m['regularMarketPrice'], 'time': m['regularMarketTime'] * 1000}
    except Exception:
        return None


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        if not url.path.startswith('/api/'):
            return super().do_GET()
        q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        try:
            if url.path == '/api/ping':
                return self.send_json({'ok': True})
            if url.path == '/api/chart':
                symbol = q.get('symbol', '').upper()
                rng, interval = q.get('range', '1y'), q.get('interval', '1d')
                if not SYMBOL.match(symbol) or rng not in RANGES or interval not in INTERVALS:
                    return self.send_json({'error': 'Bad request'}, 400)
                return self.send_json(chart(symbol, rng, interval))
            if url.path == '/api/quotes':
                symbols = [s for s in q.get('symbols', '').upper().split(',') if SYMBOL.match(s)][:60]
                return self.send_json([x for x in _pool.map(quote, symbols) if x])
            return self.send_json({'error': 'Not found'}, 404)
        except Exception as err:
            return self.send_json({'error': str(err)}, 502)

    def send_json(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        if not self.path.startswith('/api/'):
            self.send_header('Cache-Control', 'no-cache')  # always pick up edits to the site
        super().end_headers()

    def log_message(self, fmt, *args):
        if '/api/' not in (args[0] if args else ''):
            super().log_message(fmt, *args)


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', PORT), partial(Handler, directory=str(ROOT)))
    print(f'TimaSeaks with real prices: http://localhost:{PORT}')
    server.serve_forever()
