"""Serviço mínimo de cotação (yfinance). Só deve ser acessível pela rede interna do Compose."""
import json
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import yfinance as yf

TTL = 10  # segundos de cache por ativo, para não martelar o Yahoo
_cache: dict = {}
_lock = threading.Lock()


def get_quote(symbol: str) -> dict:
    now = time.time()
    with _lock:
        hit = _cache.get(symbol)
        if hit and now - hit[0] < TTL:
            return hit[1]
    info = yf.Ticker(symbol if symbol.startswith("^") else f"{symbol}.SA").fast_info  # índices (^BVSP) não levam .SA
    price = info["last_price"]
    try:  # o fechamento anterior SEM ajuste por proventos, o mesmo que o Profit e a brapi informam
        prev = info["regular_market_previous_close"]
    except Exception:
        prev = None
    if prev is None:
        prev = info["previous_close"]
    if price is None:
        raise ValueError("sem cotação para o ativo")
    data = {
        "symbol": symbol,
        "price": float(price),
        "previousClose": float(prev) if prev is not None else None,
        "changePct": (float(price) / float(prev) - 1) * 100 if prev else None,
        "source": "yfinance",
        "fetchedAt": int(now),
    }
    with _lock:
        _cache[symbol] = (now, data)
    return data


def get_history(symbol: str) -> dict:
    """Fechamentos diários dos últimos 5 anos (usado para comparar o desempenho com o Ibovespa)."""
    now = time.time()
    with _lock:
        hit = _cache.get("h:" + symbol)
        if hit and now - hit[0] < 3600:
            return hit[1]
    table = yf.Ticker(symbol).history(period="5y", interval="1d")["Close"].dropna()
    if table.empty:
        raise ValueError("sem histórico")
    data = {"symbol": symbol, "closes": [[day.strftime("%Y-%m-%d"), float(v)] for day, v in table.items()]}
    with _lock:
        _cache["h:" + symbol] = (now, data)
    return data


INTRADAY = {"5m": "60d", "15m": "60d", "30m": "60d", "60m": "730d"}  # o máximo que o Yahoo entrega


def get_intraday(symbol: str, interval: str) -> dict:
    """Candles intradiários de um papel da B3, para os estudos (a brapi gratuita só dá poucos dias)."""
    now = time.time()
    key = f"i:{symbol}:{interval}"
    with _lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < 900:
            return hit[1]
    table = yf.Ticker(f"{symbol}.SA").history(period=INTRADAY[interval], interval=interval)
    table = table.dropna(subset=["Open", "High", "Low", "Close"])
    if table.empty:
        raise ValueError("sem histórico intradiário")
    rows = zip(table.index, table["Open"], table["High"], table["Low"], table["Close"])
    data = {"symbol": symbol, "interval": interval,
            "candles": [[int(t.timestamp()), float(o), float(h), float(l), float(c)] for t, o, h, l, c in rows]}
    with _lock:
        _cache[key] = (now, data)
    return data


# timeframe do Prophet -> (período, intervalo) no Yahoo; o período é o máximo que ele entrega naquele intervalo
CANDLES = {"1m": ("7d", "1m"), "5m": ("60d", "5m"), "15m": ("60d", "15m"), "30m": ("60d", "30m"),
           "60m": ("730d", "60m"), "1d": ("5y", "1d"), "1wk": ("5y", "1wk"), "1mo": ("10y", "1mo")}


def _candles_ttl(key: str) -> int:
    return 300 if key.endswith((":1d", ":1wk", ":1mo")) else 60


def get_candles(symbol: str, tf: str) -> dict:
    """Candles de um papel da B3 (reserva da brapi). Sem ajuste por proventos, como a brapi."""
    now = time.time()
    key = f"c:{symbol}:{tf}"
    ttl = _candles_ttl(key)
    with _lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]
    period, interval = CANDLES[tf]
    table = yf.Ticker(f"{symbol}.SA").history(period=period, interval=interval, auto_adjust=False)
    table = table.dropna(subset=["Open", "High", "Low", "Close"])
    if table.empty:
        raise ValueError("sem candles")
    rows = zip(table.index, table["Open"], table["High"], table["Low"], table["Close"], table["Volume"])
    data = {"symbol": symbol, "tf": tf,
            "candles": [[int(t.timestamp()), float(o), float(h), float(l), float(c), float(v)] for t, o, h, l, c, v in rows]}
    with _lock:
        for old in [k for k, (at, _) in _cache.items() if k.startswith("c:") and now - at >= _candles_ttl(k)]:
            del _cache[old]  # o worker pede dezenas de papéis em 5 minutos por dia, e cada lista ocupa megabytes
        _cache[key] = (now, data)
    return data


class Handler(BaseHTTPRequestHandler):
    def _send(self, code: int, body: dict):
        raw = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/health":
            return self._send(200, {"ok": True})
        if url.path == "/history":
            if (parse_qs(url.query).get("symbol") or [""])[0] != "^BVSP":
                return self._send(400, {"error": "só o índice ^BVSP"})
            try:
                return self._send(200, get_history("^BVSP"))
            except Exception as e:
                return self._send(502, {"error": f"falha ao obter histórico: {e}"})
        if url.path == "/intraday":
            query = parse_qs(url.query)
            symbol, interval = (query.get("symbol") or [""])[0].upper(), (query.get("interval") or [""])[0]
            if not re.fullmatch(r"[A-Z0-9]{4,8}", symbol) or interval not in INTRADAY:
                return self._send(400, {"error": "papel ou intervalo inválido"})
            try:
                return self._send(200, get_intraday(symbol, interval))
            except Exception as e:
                return self._send(502, {"error": f"falha ao obter histórico: {e}"})
        if url.path == "/candles":
            query = parse_qs(url.query)
            symbol, tf = (query.get("symbol") or [""])[0].upper(), (query.get("tf") or [""])[0]
            if not re.fullmatch(r"[A-Z0-9]{4,8}", symbol) or tf not in CANDLES:
                return self._send(400, {"error": "papel ou timeframe inválido"})
            try:
                return self._send(200, get_candles(symbol, tf))
            except Exception as e:
                return self._send(502, {"error": f"falha ao obter candles: {e}"})
        if url.path != "/quote":
            return self._send(404, {"error": "não encontrado"})
        symbol = (parse_qs(url.query).get("symbol") or [""])[0].upper()
        if not re.fullmatch(r"\^BVSP|[A-Z0-9]{4,8}", symbol):
            return self._send(400, {"error": "símbolo inválido"})
        try:
            self._send(200, get_quote(symbol))
        except Exception as e:  # yfinance levanta vários tipos de erro de rede/dados
            self._send(502, {"error": f"falha ao obter cotação: {e}"})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
