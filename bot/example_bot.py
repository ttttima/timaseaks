"""Starter prediction bot for SignalDesk. Standard library only.

Run:  python bot/example_bot.py
Then in the website: Settings -> Bot endpoint -> http://localhost:8000/predict

Replace `make_prediction` with your own model.
"""
import json
from http.server import BaseHTTPRequestHandler, HTTPServer


def make_prediction(symbol, closes):
    """Return a score from -100 (strong sell) to +100 (strong buy) and the reasons for it."""
    if len(closes) < 50:
        return {"score": 0, "signal": "HOLD", "reasons": [{"label": "Not enough data", "points": 0}]}

    avg_10 = sum(closes[-10:]) / 10
    avg_50 = sum(closes[-50:]) / 50
    gap = (avg_10 / avg_50 - 1) * 100
    score = max(-100, min(100, round(gap * 10)))
    signal = "BUY" if score >= 25 else "SELL" if score <= -25 else "HOLD"
    return {
        "score": score,
        "signal": signal,
        "reasons": [{"label": f"10-day avg vs 50-day avg: {gap:+.1f}%", "points": score}],
    }


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_POST(self):
        if self.path != "/predict":
            self.send_response(404)
            self.end_headers()
            return
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        result = make_prediction(body["symbol"], body["closes"])
        data = json.dumps(result).encode()
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    print("Bot listening on http://localhost:8000/predict")
    HTTPServer(("127.0.0.1", 8000), Handler).serve_forever()
