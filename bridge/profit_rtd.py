"""Ponte do Profit: lê o RTD do Profit (Nelogica / Toro Trader) e envia as cotações ao Prophet.

SÓ LÊ cotações. Não envia ordens e não escreve nada no Profit.

Roda com o Python do Windows dentro do Wine, no MESMO prefixo do Profit (o COM só enxerga o Profit ali).
Instalação e uso: bridge/README.md. Fica de olho no Profit: se ele estiver fechado, espera; se fechar ou travar,
reconecta sozinho. Quem o mantém ligado é o run.sh (ou o serviço systemd).

Com o Profit fechado, a espera é fora do Wine (`--wait`, no Python do Linux): se o Profit cair, o Wine guarda o endereço
do processo morto ("RPC server unavailable") até todos os programas dele saírem, e a ponte não pode ser quem o segura.

Quais papéis: os da lista de RTD do próprio Profit (lida do registro, a cada poucos segundos) mais os de `symbols`
no bridge.json. Pôs ou tirou um papel no Profit, a ponte acompanha sozinha.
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
# onde o Profit guarda a lista de RTD/DDE dele (HKEY_CURRENT_USER): um valor por papel, com nome "PETR4_B_0"
PROFIT_LIST_KEY = r"Software\Nelogica\ToroTrader\1.0\DDE"

# campo do RTD -> campo enviado ao Prophet
FIELDS = {"ULT": "last", "ABE": "open", "MAX": "high", "MIN": "low", "FEC": "prevClose",
          "QTT": "qty", "VOL": "fin", "NEG": "trades", "HOR": "hor"}
RTD_NAME = {v: k for k, v in FIELDS.items()}  # campo do Prophet -> campo do RTD
TEXT_FIELDS = {"hor"}

SEND_EVERY_S = 1.0      # no máximo um envio por segundo quando há mudança
KEEPALIVE_S = 5.0       # reenvia tudo a cada tanto, para o Prophet saber que a ponte está viva
POLL_S = 0.5            # consulta ao RTD
WAIT_PROFIT_S = 15.0    # Profit fechado: espera isto entre as checagens
LOGIN_CLASS = "TLoginForm"  # janela de login do Profit
LOGIN_SETTLE_S = 20.0   # só fala com o RTD depois de tanto tempo seguido sem a tela de login (ela leva uns 6 s para aparecer)
LOGIN_POLL_S = 2.0
RETRY_S = 10.0          # depois de uma falha
HANG_S = 60.0           # sem progresso por este tempo = travou; sai e o run.sh sobe de novo
LOG_REPEAT_S = 60.0     # a mesma mensagem de erro no máximo uma vez por minuto
CONFIG_CHECK_S = 5.0    # de quanto em quanto tempo olha se o bridge.json mudou
LIST_CHECK_S = 3.0      # e se a lista de RTD do Profit mudou (vale depois de duas leituras iguais)
INVALID_RETRY_S = 60.0  # papel que o Profit chamou de "Ativo Inválido": pede de novo neste intervalo
INVALID_LOG_S = 600.0   # e repete o aviso no máximo a cada 10 min
MAX_SYMBOLS = 50        # o Prophet recusa mais de 50 cotações por envio

HOR_RE = re.compile(r"^\d{2}:\d{2}:\d{2}$")
SYMBOL_RE = re.compile(r"^[A-Z0-9]{4,8}$")
LISTED_RE = re.compile(r"^([A-Z0-9]{4,8})_B_0$")  # "_B_" é a Bovespa; futuros são "_F_"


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


def full_name(symbol):
    """Nome completo do papel no Profit (com o mercado)."""
    return f"{symbol}_B_0"


def parse_listed(names):
    """Papéis da B3 na lista de RTD do Profit. Futuros (INDFUT_F_0) ficam de fora: o Prophet só trata papéis à vista."""
    found = (LISTED_RE.match(n) for n in names if isinstance(n, str))
    return sorted({m.group(1) for m in found if m})


def wanted_symbols(cfg, listed):
    """Os do bridge.json primeiro, depois os da lista do Profit; sem repetir. Devolve (os que cabem, os que sobraram)."""
    every = list(dict.fromkeys(cfg["symbols"] + (listed if cfg["auto"] else [])))
    return every[:MAX_SYMBOLS], every[MAX_SYMBOLS:]


class ProfitList:
    """
    Lista de RTD do Profit. `read` devolve os papéis, ou None se não deu para ler (aí vale a última lista conhecida).
    O Profit apaga e regrava a lista ao salvar: uma mudança só vale quando duas leituras seguidas dão o mesmo.
    """

    def __init__(self, read, every=LIST_CHECK_S):
        self.read, self.every = read, every
        self.symbols = read() or []
        self.pending = None
        self.last_check = time.time()

    def poll(self, now=None):
        """True se a lista mudou (e já está em self.symbols)."""
        now = time.time() if now is None else now
        if now - self.last_check < self.every:
            return False
        self.last_check = now
        got = self.read()
        if got is None or got == self.symbols:
            self.pending = None
            return False
        if got != self.pending:
            self.pending = got
            return False
        self.symbols, self.pending = got, None
        return True


def parse_reg_list(text):
    """A lista de RTD do Profit no user.reg do Wine (texto), para ler com o Wine desligado. None se não estiver lá."""
    head = "[" + PROFIT_LIST_KEY.replace("\\", "\\\\") + "]"
    names, inside = [], False
    for line in text.splitlines():
        if line.startswith("["):
            if inside:
                break
            inside = line.startswith(head)
        elif inside and line.startswith('"'):
            names.append(line[1:].split('"', 1)[0])
    return parse_listed(names) if inside or names else None


class LoginGate:
    """
    Diz quando dá para falar com o RTD. Antes do login cada chamada causa um erro dentro do Profit (Access violation), e
    em 31/12 ele caiu 1 s depois de um login em que a ponte tinha insistido por 2 minutos.
    """

    def __init__(self, settle=LOGIN_SETTLE_S):
        self.settle, self.since = settle, None

    def ready(self, running, login_open, now):
        if not running or login_open:
            self.since = None
            return False
        if self.since is None:
            self.since = now
        return now - self.since >= self.settle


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
    auto = cfg.get("auto", True)  # acompanhar também a lista de RTD do Profit
    if not isinstance(auto, bool):
        raise ValueError("auto deve ser true ou false")
    if not url.startswith(("http://127.0.0.1", "http://localhost", "https://")):
        raise ValueError("url deve ser http://127.0.0.1:... (este computador) ou https://...")
    if len(token) < 24 or token.startswith("cole-"):
        raise ValueError("token ausente: copie o BRIDGE_TOKEN do .env para o bridge.json")
    if (not symbols and not auto) or any(not SYMBOL_RE.match(s) for s in symbols):
        raise ValueError("symbols deve ser uma lista de códigos da B3, ex.: [\"PETR4\", \"VALE3\"] (só pode ficar vazia com auto: true)")
    if len(symbols) > MAX_SYMBOLS:
        raise ValueError(f"no máximo {MAX_SYMBOLS} papéis (são {len(symbols)})")
    return {"url": url, "token": token, "symbols": symbols, "auto": auto}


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

def sync_report(listed, refused=None, profit=True):
    """O que a ponte acompanha, para o Prophet mostrar. Sem `refused` (Profit fechado), o Prophet mantém o que já sabia."""
    out = {"profit": profit, "listed": list(listed)}
    return out if refused is None else {**out, "refused": sorted(refused)}


def post(url, token, quotes, sync=None, timeout=5):
    """
    Envia as cotações e, se houver, o relatório dos papéis acompanhados. Devolve (ok, texto).
    quotes=None (Profit fechado) vai sem o campo: um Prophet antigo recusa, em vez de achar que a ponte está enviando.
    """
    body = {k: v for k, v in (("quotes", quotes), ("sync", sync)) if v is not None}
    req = urllib.request.Request(
        url, data=json.dumps(body).encode(), method="POST",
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


def login_open():
    """A tela de login do Profit está na frente? (Só é chamada com o Profit aberto.)"""
    import ctypes
    from ctypes import wintypes
    u32 = ctypes.WinDLL("user32", use_last_error=True)
    PROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    u32.EnumWindows.argtypes = [PROC, wintypes.LPARAM]
    u32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    u32.IsWindowVisible.argtypes = [wintypes.HWND]
    found = []

    def each(hwnd, _):
        name = ctypes.create_unicode_buffer(64)
        u32.GetClassNameW(hwnd, name, 64)
        if name.value == LOGIN_CLASS and u32.IsWindowVisible(hwnd):
            found.append(hwnd)
        return True

    u32.EnumWindows(PROC(each), 0)
    return bool(found)


def read_profit_list():
    """Lê a lista de RTD do Profit no registro (só leitura). None se ela não existe ou não deu para ler."""
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, PROFIT_LIST_KEY, 0, winreg.KEY_READ) as k:
            return parse_listed([winreg.EnumValue(k, i)[0] for i in range(winreg.QueryInfoKey(k)[1])])
    except OSError as e:  # sem a chave, ou o Profit mexeu nela no meio da leitura
        log(f"não deu para ler a lista de RTD do Profit ({e}): vale a última conhecida", key="list", every=INVALID_LOG_S)
        return None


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
        self.names = {}    # papel -> como ele é pedido ao Profit (o código, ou o nome completo)
        self.next_tid = 1
        self.initial = []  # valores iniciais devolvidos pelo ConnectData
        try:
            for symbol in symbols:
                self.initial += self.add(symbol)
        except Exception:
            self.close()  # não deixa no Profit uma sessão pela metade
            raise

    def _connect(self, tid, symbol, field):
        from ctypes import byref
        from comtypes.automation import VARIANT_BOOL
        name = self.names.get(symbol, symbol)
        return self.disp.Invoke(self.ids["ConnectData"], tid, (name, RTD_NAME[field]), byref(VARIANT_BOOL(True)))

    def _connect_all(self, symbol, tids):
        """
        Pede todos os campos de um papel. Pelo código o Profit só acha o que já carregou nesta sessão; se ele recusar,
        pede de novo pelo nome completo, com o mercado. Recusado dos dois jeitos, fica pedido pelo código.
        """
        def ask(name):
            self.names[symbol] = name
            return [(symbol, field, self._connect(tid, symbol, field)) for tid, field in tids]

        out = ask(symbol)
        for name in (full_name(symbol), symbol):
            if not any(field == "last" and is_invalid_asset(v) for _, field, v in out):
                break
            for tid, _ in tids:
                self._disconnect(tid)
            out = ask(name)
        return out

    def _disconnect(self, tid):
        try:
            self.disp.Invoke(self.ids["DisconnectData"], tid)
        except Exception:
            pass

    def add(self, symbol):
        """Passa a acompanhar um papel. Devolve os valores iniciais: [(papel, campo, valor)]."""
        tids = []
        for field in FIELDS.values():
            self.topics[self.next_tid] = (symbol, field)
            tids.append((self.next_tid, field))
            self.next_tid += 1
        return self._connect_all(symbol, tids)

    def remove(self, symbol):
        for tid in [t for t, (s, _) in self.topics.items() if s == symbol]:
            self._disconnect(tid)
            del self.topics[tid]
        self.names.pop(symbol, None)

    def reconnect(self, symbols):
        """Pede de novo estes papéis (um 'Ativo Inválido' pode passar a valer quando é aberto no Profit)."""
        out = []
        for symbol in sorted(symbols):
            tids = [(tid, field) for tid, (s, field) in sorted(self.topics.items()) if s == symbol]
            for tid, _ in tids:
                self._disconnect(tid)
            out += self._connect_all(symbol, tids)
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
        log(f"{s}: o Profit respondeu 'Ativo Inválido' (código errado, ou papel ainda não carregado nesta sessão do Profit: "
            f"abra-o em um gráfico ou na grade): sem cotação", key=f"inv-{s}", every=INVALID_LOG_S)


def current_symbols(watcher, listed):
    """Papéis a acompanhar agora (avisa se a soma passou do limite)."""
    symbols, left = wanted_symbols(watcher.cfg, listed.symbols)
    if left:
        log(f"mais de {MAX_SYMBOLS} papéis: ficaram de fora {', '.join(left)}", key="cap", every=INVALID_LOG_S)
    return symbols


def apply_symbols(symbols, book, rtd):
    """A lista mudou: acompanha os papéis novos e larga os que saíram, sem desconectar do Profit. True se mudou algo."""
    added, removed = diff_symbols(list(book.data), symbols)
    for s in removed:
        rtd.remove(s)
        book.remove(s)
    for s in added:
        book.add(s)
        for symbol, field, v in rtd.add(s):
            book.set(symbol, field, v)
    parts = ([f"adicionados {', '.join(added)}"] if added else []) + ([f"removidos {', '.join(removed)}"] if removed else [])
    if parts:
        log("papéis atualizados: " + "; ".join(parts))
        report_invalid(book)
    return bool(parts)


def retry_invalid(book, rtd):
    """Pede de novo os papéis que o Profit chamou de 'Ativo Inválido' (ele pode ter passado a ter o papel)."""
    before = set(book.invalid)
    for symbol, field, v in rtd.reconnect(before):
        book.set(symbol, field, v)
    for s in sorted(before - book.invalid):
        log(f"{s}: o Profit passou a responder, cotação disponível")
    report_invalid(book)


def report_waiting(watcher, listed):
    """Sem falar com o RTD, a lista do Profit está no registro: o Prophet já pode mostrar o que vai sincronizar."""
    watcher.poll()
    listed.poll()
    ok, text = post(watcher.cfg["url"], watcher.cfg["token"], None, sync_report(current_symbols(watcher, listed), profit=False))
    if not ok:
        log(f"falha ao enviar ao Prophet: {text}", key="post")


def profit_running_outside():
    """O Profit está aberto? Visto do Linux, sem ligar o Wine."""
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{pid}/comm", encoding="utf-8", errors="replace") as f:
                if f.read().strip().lower() == PROFIT_EXE:
                    return True
        except OSError:  # o processo acabou no meio
            pass
    return False


def wait_outside(prefix, config=None):
    """Espera o Profit abrir, sem Wine, contando ao Prophet o que vai sincronizar. Volta quando ele abre."""
    config = config or os.path.join(prefix, "drive_c", "pyrtd", "bridge.json")

    def read():
        try:
            with open(os.path.join(prefix, "user.reg"), encoding="latin-1") as f:
                return parse_reg_list(f.read())
        except OSError:
            return None

    watcher = ConfigWatcher(config, load_config(config))
    listed = ProfitList(read)
    last_report = 0.0
    while not profit_running_outside():
        log("Profit fechado: aguardando", key="wait", every=INVALID_LOG_S)
        if time.time() - last_report >= WAIT_PROFIT_S:
            last_report = time.time()
            report_waiting(watcher, listed)
        time.sleep(LOGIN_POLL_S)


def run_once(watcher, listed, send=True, seconds=None):
    """Conecta, lê e envia até o Profit fechar ou dar erro. Devolve o motivo de ter parado."""
    watcher.poll(force=True)
    listed.poll()
    symbols = current_symbols(watcher, listed)
    book = Book(symbols)
    rtd = Rtd(symbols)
    try:
        for symbol, field, v in rtd.initial:
            book.set(symbol, field, v)
        log(f"conectado ao RTD do Profit: {', '.join(symbols) or 'nenhum papel na lista de RTD dele'}")
        report_invalid(book)
        started = time.time()
        last_send = last_full = 0.0
        sent = failed = 0
        last_profit_check = last_report = last_retry = time.time()
        while True:
            progress()
            now = time.time()
            changed_cfg, changed_list = watcher.poll(), listed.poll()
            if changed_cfg or changed_list:
                if apply_symbols(current_symbols(watcher, listed), book, rtd):
                    last_full = 0.0  # conta ao Prophet já, sem esperar o próximo envio completo
                elif changed_cfg:
                    log("bridge.json relido: mesmos papéis")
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
                sync = sync_report(book.data, book.invalid) if full else None
                ok, text = post(watcher.cfg["url"], watcher.cfg["token"], quotes, sync)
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
    ap.add_argument("--config", default=os.environ.get("PROPHET_BRIDGE_CONFIG"))
    ap.add_argument("--wait", metavar="PREFIXO", help="fora do Wine: espera o Profit abrir e termina (usado pelo run.sh)")
    ap.add_argument("--check", type=int, metavar="SEG", help="só lê o RTD por SEG segundos e mostra o que leu, sem enviar")
    args = ap.parse_args()
    if args.wait:
        try:
            wait_outside(args.wait, args.config)
        except (OSError, ValueError) as e:
            print(f"configuração inválida: {e}", flush=True)
            sys.exit(2)
        return
    args.config = args.config or os.path.join(os.path.dirname(os.path.abspath(sys.executable)), "bridge.json")
    try:
        cfg = load_config(args.config)
    except Exception as e:
        print(f"configuração inválida ({args.config}): {e}", flush=True)
        os._exit(2)
    watcher = ConfigWatcher(args.config, cfg)
    listed = ProfitList(read_profit_list)
    start_hang_guard()
    import pythoncom
    pythoncom.CoInitialize()
    gate = LoginGate()
    last_report = 0.0
    while True:
        progress()
        running = profit_running()
        ready = gate.ready(running, running and login_open(), time.time())
        if not running:
            if args.check:
                print("o Profit não está aberto", flush=True)
                os._exit(1)
            log("Profit fechado: saindo do Wine")
            os._exit(0)
        if not ready:
            log("Profit aberto: esperando o login terminar", key="login")
            if not args.check and time.time() - last_report >= WAIT_PROFIT_S:
                last_report = time.time()
                report_waiting(watcher, listed)
            time.sleep(LOGIN_POLL_S)
            continue
        try:
            reason = run_once(watcher, listed, send=not args.check, seconds=args.check)
            if args.check:
                os._exit(0)
            log(f"parou: {reason}")
        except Exception as e:
            log(f"erro no RTD: {type(e).__name__}: {e}", key="rtd")
            if "-2147023174" in str(e):  # RPC server unavailable
                log("o Wine ainda aponta para um Profit que caiu: feche o Profit, espere uns 15 s e abra de novo", key="stale", every=INVALID_LOG_S)
            if args.check:
                os._exit(1)
        time.sleep(RETRY_S)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    os._exit(0)  # o Wine às vezes trava ao encerrar o COM
