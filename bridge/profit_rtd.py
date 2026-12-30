"""Ponte do Profit: lê o RTD do Profit (Nelogica / Toro Trader) e envia as cotações ao Prophet.

SÓ LÊ cotações. Não envia ordens e não escreve nada no Profit.

Roda com o Python do Windows dentro do Wine, no MESMO prefixo do Profit (o COM só enxerga o Profit ali).
Instalação e uso: bridge/README.md. Fica de olho no Profit: se ele estiver fechado, espera; se fechar ou travar,
reconecta sozinho. Quem o mantém ligado é o run.sh (ou o serviço systemd).
"""
import argparse
import json
import math
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request

CLSID = "{272D2E65-05FB-4500-BD7B-5905D5B0A1B8}"  # RTDTrading.RtdServer (o Wine não resolve o nome, só o CLSID)
TYPELIB = ("{EFCFBDCA-78A5-450B-8228-346C4F44D5B8}", 1, 0)
PROFIT_EXE = "profitchart.exe"

# campo do RTD -> campo enviado ao Prophet
FIELDS = {"ULT": "last", "ABE": "open", "MAX": "high", "MIN": "low", "FEC": "prevClose",
          "QTT": "qty", "VOL": "fin", "NEG": "trades", "HOR": "hor"}
RTD_NAME = {v: k for k, v in FIELDS.items()}  # campo do Prophet -> campo do RTD
TEXT_FIELDS = {"hor"}

SEND_EVERY_S = 1.0      # no máximo um envio por segundo quando há mudança
KEEPALIVE_S = 5.0       # reenvia tudo a cada tanto, para o Prophet saber que a ponte está viva
POLL_S = 0.5            # consulta ao RTD
WAIT_PROFIT_S = 15.0    # Profit fechado: espera isto entre as checagens
RETRY_S = 10.0          # depois de uma falha
HANG_S = 60.0           # sem progresso por este tempo = travou; sai e o run.sh sobe de novo
LOG_REPEAT_S = 60.0     # a mesma mensagem de erro no máximo uma vez por minuto
CONFIG_CHECK_S = 5.0    # de quanto em quanto tempo olha se o bridge.json mudou
INVALID_RETRY_S = 60.0  # papel que o Profit chamou de "Ativo Inválido": pede de novo neste intervalo
INVALID_LOG_S = 600.0   # e repete o aviso no máximo a cada 10 min
MAX_SYMBOLS = 50        # o Prophet recusa mais de 50 cotações por envio

HOR_RE = re.compile(r"^\d{2}:\d{2}:\d{2}$")
SYMBOL_RE = re.compile(r"^[A-Z0-9]{4,8}$")


# ---------------------------------------------------------------- lógica pura (testada em test_profit_rtd.py)

def clean_number(v):
    """Número do RTD, ou None (vazio, texto de erro, NaN, negativo)."""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    v = float(v)
    return v if math.isfinite(v) and v >= 0 else None


def clean_hor(v):
    return v if isinstance(v, str) and HOR_RE.match(v) else None


def is_invalid_asset(v):
    """O Profit responde o texto 'Ativo Inválido' a um código que não conhece, ou que não tem carregado/liberado."""
    return isinstance(v, str) and v.strip().lower().startswith("ativo inv")


def diff_symbols(current, wanted):
    """(a adicionar, a remover) para ir da lista atual à desejada."""
    return [s for s in wanted if s not in current], [s for s in current if s not in wanted]


class Book:
    """Último valor conhecido de cada campo de cada papel, e o que mudou desde o último envio."""

    def __init__(self, symbols):
        self.data = {s: {} for s in symbols}
        self.dirty = set()
        self.invalid = set()  # papéis a que o Profit respondeu "Ativo Inválido"

    def add(self, symbol):
        self.data.setdefault(symbol, {})

    def remove(self, symbol):
        self.data.pop(symbol, None)
        self.dirty.discard(symbol)
        self.invalid.discard(symbol)

    def set(self, symbol, field, value):
        """field é o nome do Prophet (last, open, ...). Valor inválido é ignorado."""
        if field == "last" and symbol in self.data:
            if is_invalid_asset(value):
                self.invalid.add(symbol)
            elif clean_number(value) is not None:
                self.invalid.discard(symbol)
        v = clean_hor(value) if field in TEXT_FIELDS else clean_number(value)
        if v is None or symbol not in self.data:
            return False
        if self.data[symbol].get(field) != v:
            self.data[symbol][field] = v
            self.dirty.add(symbol)
        return True

    def snapshot(self, symbol):
        d = self.data.get(symbol, {})
        if not d.get("last"):  # sem preço (ou zerado, como antes da abertura): nada a enviar
            return None
        return {"symbol": symbol, **d}

    def take_dirty(self):
        out = [s for s in (self.snapshot(x) for x in sorted(self.dirty)) if s]
        self.dirty.clear()
        return out

    def everything(self):
        return [s for s in (self.snapshot(x) for x in sorted(self.data)) if s]


def parse_refresh(result):
    """RefreshData devolve ((ids...), (valores...)); trata None e formatos estranhos."""
    try:
        ids, values = result
        return list(zip(ids, values))
    except (TypeError, ValueError):
        return []


def load_config(path):
    with open(path, encoding="utf-8") as f:
        cfg = json.load(f)
    url = str(cfg.get("url", "")).strip()
    token = str(cfg.get("token", "")).strip()
    symbols = list(dict.fromkeys(str(s).strip().upper() for s in cfg.get("symbols", [])))  # sem repetidos
    if not url.startswith(("http://127.0.0.1", "http://localhost", "https://")):
        raise ValueError("url deve ser http://127.0.0.1:... (este computador) ou https://...")
    if len(token) < 24 or token.startswith("cole-"):
        raise ValueError("token ausente: copie o BRIDGE_TOKEN do .env para o bridge.json")
    if not symbols or any(not SYMBOL_RE.match(s) for s in symbols):
        raise ValueError("symbols deve ser uma lista de códigos da B3, ex.: [\"PETR4\", \"VALE3\"]")
    if len(symbols) > MAX_SYMBOLS:
        raise ValueError(f"no máximo {MAX_SYMBOLS} papéis (são {len(symbols)})")
    return {"url": url, "token": token, "symbols": symbols}


class ConfigWatcher:
    """Relê o bridge.json quando ele muda. Arquivo inválido: avisa e segue com a configuração anterior."""

    def __init__(self, path, cfg, every=CONFIG_CHECK_S):
        self.path, self.cfg, self.every = path, cfg, every
        self.stamp = self._stamp()
        self.last_check = time.time()

    def _stamp(self):
        try:
            st = os.stat(self.path)
            return (st.st_mtime_ns, st.st_size)
        except OSError:
            return None

    def poll(self, force=False, now=None):
        """True se a configuração em uso mudou (e já está em self.cfg)."""
        now = time.time() if now is None else now
        if not force and now - self.last_check < self.every:
            return False
        self.last_check = now
        stamp = self._stamp()
        if stamp is None or stamp == self.stamp:
            return False
        self.stamp = stamp
        try:
            new = load_config(self.path)
        except Exception as e:
            log(f"bridge.json alterado, mas inválido ({e}): mantendo a configuração anterior")
            return False
        if new == self.cfg:
            return False
        self.cfg = new
        return True


# ---------------------------------------------------------------- envio ao Prophet

def post(url, token, quotes, timeout=5):
    """Envia as cotações. Devolve (ok, texto)."""
    req = urllib.request.Request(
        url, data=json.dumps({"quotes": quotes}).encode(), method="POST",
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return True, r.read().decode()[:200]
    except urllib.error.HTTPError as e:
        return False, f"HTTP {e.code}: {e.read().decode()[:120]}"
    except Exception as e:  # rede fora, Prophet reiniciando...
        return False, f"{type(e).__name__}: {e}"


class Log:
    def __init__(self):
        self.seen = {}

    def __call__(self, msg, key=None, every=None):
        now = time.time()
        if key is not None:
            if now - self.seen.get(key, 0) < (every or LOG_REPEAT_S):
                return
            self.seen[key] = now
        print(time.strftime("%Y-%m-%d %H:%M:%S"), msg, flush=True)


log = Log()
_progress = time.time()


def progress():
    global _progress
    _progress = time.time()


def start_hang_guard():
    """Uma chamada COM travada não deve deixar a ponte parada em silêncio: sai, e o run.sh sobe de novo."""
    def guard():
        while True:
            time.sleep(5)
            if time.time() - _progress > HANG_S:
                log(f"sem progresso há {HANG_S:.0f} s (Profit travado?): reiniciando a ponte")
                os._exit(3)
    threading.Thread(target=guard, daemon=True).start()


# ---------------------------------------------------------------- Windows / COM (só roda dentro do Wine)

def profit_running():
    """O Profit está aberto? (Criar o objeto RTD com ele fechado faria o COM abrir outro Profit.)"""
    import ctypes
    from ctypes import wintypes
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)

    class ENTRY(ctypes.Structure):
        _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", wintypes.DWORD),
                    ("cntThreads", wintypes.DWORD), ("th32ParentProcessID", wintypes.DWORD),
                    ("pcPriClassBase", wintypes.LONG), ("dwFlags", wintypes.DWORD), ("szExeFile", wintypes.WCHAR * 260)]

    k32.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
    k32.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
    k32.Process32FirstW.argtypes = k32.Process32NextW.argtypes = [ctypes.c_void_p, ctypes.POINTER(ENTRY)]
    k32.CloseHandle.argtypes = [ctypes.c_void_p]
    snap = k32.CreateToolhelp32Snapshot(2, 0)  # TH32CS_SNAPPROCESS
    if not snap or snap == ctypes.c_void_p(-1).value:
        return False
    try:
        e = ENTRY()
        e.dwSize = ctypes.sizeof(ENTRY)
        ok = k32.Process32FirstW(snap, ctypes.byref(e))
        while ok:
            if e.szExeFile.lower() == PROFIT_EXE:
                return True
            ok = k32.Process32NextW(snap, ctypes.byref(e))
        return False
    finally:
        k32.CloseHandle(snap)


class Rtd:
    """Cliente do servidor RTD do Profit. O Profit só aceita IDispatch (como o Excel usa)."""

    def __init__(self, symbols):
        import pythoncom
        import comtypes
        import comtypes.client
        from comtypes import COMObject, automation
        try:
            from comtypes.gen import RTDTrading as T
        except ImportError:
            comtypes.client.GetModule(TYPELIB)
            from comtypes.gen import RTDTrading as T
        self.pythoncom, self.comtypes, self.automation = pythoncom, comtypes, automation

        class Callback(COMObject):  # IRTDUpdateEvent: o Profit chama quando há dado novo
            _com_interfaces_ = [T.IRTDUpdateEvent]

            def __init__(self):
                super().__init__()
                self.notices = 0

            def UpdateNotify(self):
                self.notices += 1
                return 0

            def _get_HeartbeatInterval(self):
                return 15000

            def _set_HeartbeatInterval(self, v):
                pass

            def Disconnect(self):
                return 0

        self.cb = Callback()
        self.cbp = self.cb.QueryInterface(T.IRTDUpdateEvent)
        self.disp = comtypes.CoCreateInstance(comtypes.GUID(CLSID), interface=automation.IDispatch,
                                              clsctx=comtypes.CLSCTX_LOCAL_SERVER)
        self.ids = {n: self.disp.GetIDsOfNames(n)[0] for n in
                    ("ServerStart", "ConnectData", "RefreshData", "DisconnectData", "ServerTerminate")}
        if self.disp.Invoke(self.ids["ServerStart"], self.cbp) != 1:
            raise RuntimeError("o RTD do Profit recusou ServerStart (RTD não liberado na conta?)")
        self.topics = {}   # id do tópico -> (papel, campo do Prophet)
        self.next_tid = 1
        self.initial = []  # valores iniciais devolvidos pelo ConnectData
        for symbol in symbols:
            self.initial += self.add(symbol)

    def _connect(self, tid, symbol, field):
        from ctypes import byref
        from comtypes.automation import VARIANT_BOOL
        return self.disp.Invoke(self.ids["ConnectData"], tid, (symbol, RTD_NAME[field]), byref(VARIANT_BOOL(True)))

    def _disconnect(self, tid):
        try:
            self.disp.Invoke(self.ids["DisconnectData"], tid)
        except Exception:
            pass

    def add(self, symbol):
        """Passa a acompanhar um papel. Devolve os valores iniciais: [(papel, campo, valor)]."""
        out = []
        for field in FIELDS.values():
            tid = self.next_tid
            self.next_tid += 1
            self.topics[tid] = (symbol, field)
            out.append((symbol, field, self._connect(tid, symbol, field)))
        return out

    def remove(self, symbol):
        for tid in [t for t, (s, _) in self.topics.items() if s == symbol]:
            self._disconnect(tid)
            del self.topics[tid]

    def reconnect(self, symbols):
        """Pede de novo estes papéis (um 'Ativo Inválido' pode passar a valer quando é aberto no Profit)."""
        out = []
        for tid, (symbol, field) in sorted(self.topics.items()):
            if symbol in symbols:
                self._disconnect(tid)
                out.append((symbol, field, self._connect(tid, symbol, field)))
        return out

    def refresh(self):
        """Valores que mudaram desde a última chamada: [(papel, campo, valor)]."""
        from ctypes import byref, c_int
        self.pythoncom.PumpWaitingMessages()  # os avisos do Profit chegam por aqui
        out = []
        for tid, v in parse_refresh(self.disp.Invoke(self.ids["RefreshData"], byref(c_int(0)))):
            if tid in self.topics:
                out.append((*self.topics[tid], v))
        return out

    def close(self):
        for tid in list(self.topics):
            self._disconnect(tid)
        try:
            self.disp.Invoke(self.ids["ServerTerminate"])
        except Exception:
            pass


# ---------------------------------------------------------------- laço principal

def report_invalid(book):
    for s in sorted(book.invalid):
        log(f"{s}: o Profit respondeu 'Ativo Inválido' (código errado, ou papel que o Profit não tem carregado/liberado): "
            f"sem cotação", key=f"inv-{s}", every=INVALID_LOG_S)


def apply_config(cfg, book, rtd):
    """O bridge.json mudou: acompanha os papéis novos, larga os que saíram, sem desconectar do Profit."""
    added, removed = diff_symbols(list(book.data), cfg["symbols"])
    for s in removed:
        rtd.remove(s)
        book.remove(s)
    for s in added:
        book.add(s)
        for symbol, field, v in rtd.add(s):
            book.set(symbol, field, v)
    parts = ([f"adicionados {', '.join(added)}"] if added else []) + ([f"removidos {', '.join(removed)}"] if removed else [])
    log("bridge.json relido: " + ("; ".join(parts) if parts else "mesmos papéis (url ou token mudou)"))
    report_invalid(book)


def retry_invalid(book, rtd):
    """Pede de novo os papéis que o Profit chamou de 'Ativo Inválido' (ele pode ter passado a ter o papel)."""
    before = set(book.invalid)
    for symbol, field, v in rtd.reconnect(before):
        book.set(symbol, field, v)
    for s in sorted(before - book.invalid):
        log(f"{s}: o Profit passou a responder, cotação disponível")
    report_invalid(book)


def run_once(watcher, send=True, seconds=None):
    """Conecta, lê e envia até o Profit fechar ou dar erro. Devolve o motivo de ter parado."""
    watcher.poll(force=True)
    cfg = watcher.cfg
    book = Book(cfg["symbols"])
    rtd = Rtd(cfg["symbols"])
    try:
        for symbol, field, v in rtd.initial:
            book.set(symbol, field, v)
        log(f"conectado ao RTD do Profit: {', '.join(cfg['symbols'])}")
        report_invalid(book)
        started = time.time()
        last_send = last_full = 0.0
        sent = failed = 0
        last_profit_check = last_report = last_retry = time.time()
        while True:
            progress()
            now = time.time()
            if watcher.poll():
                apply_config(watcher.cfg, book, rtd)
            for symbol, field, v in rtd.refresh():
                book.set(symbol, field, v)
            if book.invalid and now - last_retry >= INVALID_RETRY_S:
                last_retry = now
                retry_invalid(book, rtd)
            if seconds is not None and now - started >= seconds:
                for s in book.everything():
                    print(json.dumps(s, ensure_ascii=False), flush=True)
                return "teste concluído"
            full = now - last_full >= KEEPALIVE_S
            if send and (full or (book.dirty and now - last_send >= SEND_EVERY_S)):
                quotes = book.everything() if full else book.take_dirty()
                book.dirty.clear()
                ok, text = post(watcher.cfg["url"], watcher.cfg["token"], quotes)
                last_send = now
                if full:
                    last_full = now
                if ok:
                    sent += 1
                    if sent == 1 or failed:
                        log(f"enviando ao Prophet ({len(quotes)} cotação(ões)): {text}")
                    failed = 0
                else:
                    failed += 1
                    log(f"falha ao enviar ao Prophet: {text}", key="post")
            if now - last_report >= 600:
                log(f"em funcionamento: {sent} envios nos últimos 10 min", key="report")
                sent, last_report = 0, now
            if now - last_profit_check >= 10:
                last_profit_check = now
                if not profit_running():
                    return "o Profit foi fechado"
            time.sleep(POLL_S)
    finally:
        rtd.close()


def main():
    ap = argparse.ArgumentParser(description="Ponte RTD do Profit para o Prophet (só leitura)")
    ap.add_argument("--config", default=os.environ.get("PROPHET_BRIDGE_CONFIG") or
                    os.path.join(os.path.dirname(os.path.abspath(sys.executable)), "bridge.json"))
    ap.add_argument("--check", type=int, metavar="SEG", help="só lê o RTD por SEG segundos e mostra o que leu, sem enviar")
    args = ap.parse_args()
    try:
        cfg = load_config(args.config)
    except Exception as e:
        print(f"configuração inválida ({args.config}): {e}", flush=True)
        os._exit(2)
    watcher = ConfigWatcher(args.config, cfg)
    start_hang_guard()
    import pythoncom
    pythoncom.CoInitialize()
    while True:
        progress()
        if not profit_running():
            if args.check:
                print("o Profit não está aberto", flush=True)
                os._exit(1)
            log("Profit fechado: aguardando", key="wait")
            time.sleep(WAIT_PROFIT_S)
            continue
        try:
            reason = run_once(watcher, send=not args.check, seconds=args.check)
            if args.check:
                os._exit(0)
            log(f"parou: {reason}")
        except Exception as e:
            log(f"erro no RTD: {type(e).__name__}: {e}", key="rtd")
            if args.check:
                os._exit(1)
        time.sleep(RETRY_S)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    os._exit(0)  # o Wine às vezes trava ao encerrar o COM
