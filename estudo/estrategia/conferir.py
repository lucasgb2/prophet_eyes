"""Conferência independente: refaz as doze estratégias sem usar nenhum código do app, só os dados e o texto de criterios.md e
catalogo.md. Operações, acerto, média, vantagem, fator de lucro, metades e "sem o melhor ano" têm de ser iguais aos do app.

Uso: python3 conferir.py scan.csv bova.csv [chaves]   (sem chaves, roda as doze)
scan.csv é o mesmo arquivo de dados.ts: papel, epoch, abertura, máxima, mínima, fechamento, volume, financeiro, dismes e a marca de
evento (B, C ou nada). bova.csv: epoch, abertura, máxima, mínima, fechamento, volume do BOVA11.
"""
import csv
import math
import re
import sys
from collections import defaultdict
from datetime import datetime, timezone

COST = 0.2  # % por operação
TOP, WARMUP, GAP_DAYS = 50, 252, 15


def gt(a, b):
    """Maior de verdade: diferença de arredondamento (menos de 1 parte em 1 bilhão) é empate."""
    return a - b > 1e-9 * abs(b)


def ge(a, b):
    return not gt(b, a)


rows = defaultdict(list)
for r in csv.reader(open(sys.argv[1])):
    if re.fullmatch(r'[A-Z0-9]{4}(3|4|5|6|11)', r[0]) and r[0] != 'IBOV11':
        rows[r[0]].append((int(r[1]), *map(float, r[2:8]), int(r[8]), r[9] if len(r) > 9 else ''))
bova = [(int(r[0]), float(r[4])) for r in csv.reader(open(sys.argv[2])) if r]
market = {(b[0] - 10800) // 86400: (b[1] / a[1] - 1) * 100 for a, b in zip(bova, bova[1:])}

# ---------------------------------------------------------------- preços ajustados por desdobramento e grupamento
TIMES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50, 100]
RATIOS = [1 / k for k in TIMES] + [2 / 3, 5 / 7, 1.5] + TIMES


def adjust(x):
    """De hoje para trás: corrige o passado quando o nº de distribuição mudou e a abertura saltou. Em proporção usual muda o
    preço e a quantidade; fora delas, para baixo é cisão (só o preço) e para cima é grupamento incomum (os dois). Salto menor só
    conta no primeiro pregão com a marca da B3: bonificação (B), pelas faixas de criterios.md, ou cisão (C)."""
    f, q, out = 1.0, 1.0, []
    for i in range(len(x) - 1, -1, -1):
        t, o, h, l, c, v, fin, dist, mark = x[i]
        out.append([t, o * f, h * f, l * f, c * f, round(v / q), fin])
        if i and x[i - 1][7] != dist:
            jump = o / x[i - 1][4]
            if jump <= .72 or jump >= 1.4:
                ratio = min(RATIOS, key=lambda k: abs(math.log(jump / k)))
                usual = abs(math.log(jump / ratio)) <= .12
                step = ratio if usual else jump
                f *= step
                if usual or jump > 1:
                    q *= step
            elif mark == 'B' and x[i - 1][8] != 'B' and jump <= .98:
                new = 30 if jump <= .79 else 25 if jump <= .81 else 20 if jump <= .86 else 10 if jump <= .94 else 5
                f, q = f / (1 + new / 100), q / (1 + new / 100)
            elif mark == 'C' and x[i - 1][8] != 'C' and jump <= .98:
                f *= jump
    return out[::-1]


# papel que some por mais de 15 dias volta como outro papel
papers = []
for s, x in rows.items():
    cut = [0] + [i for i in range(1, len(x)) if x[i][0] - x[i - 1][0] > GAP_DAYS * 86400] + [len(x)]
    papers += [(s, adjust(x[a:b])) for a, b in zip(cut, cut[1:]) if b - a >= WARMUP]

# ---------------------------------------------------------------- universo: os 50 de maior financeiro médio de 20 dias
by_day = defaultdict(list)
for k, (s, x) in enumerate(papers):
    for i in range(WARMUP - 1, len(x)):
        by_day[x[i][0]].append((-sum(y[6] for y in x[i - 19:i + 1]) / 20, k, i))
eligible = [set() for _ in papers]
for day in by_day.values():
    for _, k, i in sorted(day)[:TOP]:
        eligible[k].add(i)
used = [k for k in range(len(papers)) if eligible[k]]

# ---------------------------------------------------------------- régua: todos os elegíveis, mesma compra e mesma venda
index = [{y[0]: i for i, y in enumerate(x)} for _, x in papers]
bought = defaultdict(list)
for k in used:
    for i in eligible[k]:
        if i + 1 < len(papers[k][1]):
            bought[papers[k][1][i + 1][0]].append((k, i + 1))
memo = {}


def ruler(t0, t1, at_open):
    if (t0, t1, at_open) not in memo:
        total = 0
        for k, i in bought[t0]:
            x, j = papers[k][1], index[k].get(t1)
            exact = j is not None
            if not exact:  # não negociou no dia da venda: vale o último fechamento
                j = i
                while j + 1 < len(x) and x[j + 1][0] <= t1:
                    j += 1
            total += (x[j][1] if at_open and exact else x[j][4]) / x[i][1] - 1
        memo[t0, t1, at_open] = total / len(bought[t0]) * 100 - COST
    return memo[t0, t1, at_open]


# ---------------------------------------------------------------- indicadores
def closes(x):
    return [y[4] for y in x]


def sma(v, n):
    return [None if i < n - 1 else sum(v[i - n + 1:i + 1]) / n for i in range(len(v))]


def ema(v, n):
    out, e = [None] * (n - 1), sum(v[:n]) / n
    out.append(e)
    for a in v[n:]:
        e += (a - e) * 2 / (n + 1)
        out.append(e)
    return out


def wilder(v, n, first):
    out, a = [None] * len(v), None
    for i in range(first + n - 1, len(v)):
        a = sum(v[first:first + n]) / n if a is None else (a * (n - 1) + v[i]) / n
        out[i] = a
    return out


def rsi(c, n):
    d = [0] + [b - a for a, b in zip(c, c[1:])]
    up, down = wilder([max(q, 0) for q in d], n, 1), wilder([max(-q, 0) for q in d], n, 1)
    return [None if a is None else 100 if b == 0 else 100 - 100 / (1 + a / b) for a, b in zip(up, down)]


def atr(x, n):
    return wilder([x[0][2] - x[0][3]] + [max(b[2], a[4]) - min(b[3], a[4]) for a, b in zip(x, x[1:])], n, 0)


# ---------------------------------------------------------------- operações
def trades(buy, stop, target, sell, max_bars):
    """Sinal no fechamento, compra na abertura seguinte; stop antes do alvo no mesmo candle; venda por condição ou prazo na
    abertura seguinte. Só o primeiro candle de uma sequência dá sinal."""
    out = []
    for k in used:
        x = papers[k][1]
        buy_at, stop_at, target_at, sell_at = buy(x), stop(x), target(x), sell(x)
        ok = [buy_at(i) for i in range(len(x))]
        pos = order = None
        for j, (t, o, h, l, c, *_) in enumerate(x):
            if order == 'buy':
                s = stop_at(j - 1, o)
                g = target_at(j, o, s)
                if s is not None and gt(o, s) and (g is None or gt(g, o)):
                    pos = (j, t, o, s)
            elif order == 'sell':
                out.append((pos[1], t, (o / pos[2] - 1) * 100 - COST, True))
                pos = None
            order = None
            if pos:
                g = target_at(j, pos[2], pos[3])
                price = min(o, pos[3]) if ge(pos[3], l) else max(o, g) if g is not None and gt(h, g) else None  # no alvo, tocar não basta
                if price is not None:
                    out.append((pos[1], t, (price / pos[2] - 1) * 100 - COST, False))
                    pos = None
            if pos:
                if sell_at(j) or (max_bars and j - pos[0] + 1 >= max_bars):
                    order = 'sell'
            elif ok[j] and not (j and ok[j - 1]) and j in eligible[k]:
                order = 'buy'
        if pos:  # aberta no fim dos dados: marcada no último fechamento
            out.append((pos[1], x[-1][0], (x[-1][4] / pos[2] - 1) * 100 - COST, False))
    return out


def show(name, ops):
    n = len(ops)
    wins, losses = sum(r[2] for r in ops if r[2] > 0), -sum(r[2] for r in ops if r[2] <= 0)
    edge = sum(r[2] - ruler(r[0], r[1], r[3]) for r in ops) / n
    # metades por data da compra e, sem o ano que mais somou vantagem
    e = sorted(((r[0], r[2] - ruler(r[0], r[1], r[3])) for r in ops), key=lambda z: z[0])
    year = lambda t: datetime.fromtimestamp(t - 10800, timezone.utc).year
    total = defaultdict(float)
    for t, v in e:
        total[year(t)] += v
    best = max(total, key=total.get)
    mean = lambda a: sum(a) / len(a)
    rest = [v for t, v in e if year(t) != best]
    print(f'{name} | {n} | {sum(r[2] > 0 for r in ops) / n:.1%} | {sum(r[2] for r in ops) / n:+.4f} | {edge:+.4f} | {wins / losses:.3f} | '
          f'{mean([v for _, v in e[:n // 2]]):+.2f} e {mean([v for _, v in e[n // 2:]]):+.2f} | sem {best}: {mean(rest):+.4f}', flush=True)


def never(x):
    return lambda j: False


def no_target(x):
    return lambda j, entry, s: None


def atr_stop(n, k):
    def stop(x):
        a = atr(x, n)
        return lambda i, entry: None if a[i] is None else entry - k * a[i]
    return stop


# ---------------------------------------------------------------- as regras, escritas a partir de catalogo.md e criterios.md
def ifr2_buy(x):
    c, r, m = closes(x), rsi(closes(x), 2), sma(closes(x), 200)
    return lambda i: r[i] is not None and m[i] is not None and ge(25, r[i]) and gt(c[i], m[i])


def turtle_buy(x):
    return lambda i: i >= 20 and gt(x[i][4], max(y[2] for y in x[i - 20:i]))


def turtle_sell(x):
    return lambda j: j >= 10 and gt(min(y[3] for y in x[j - 10:j]), x[j][4])


def spring_buy(x):
    m = sma(closes(x), 200)

    def at(i):
        if i < 20 or m[i] is None:
            return False
        low, (h, l, c) = min(y[3] for y in x[i - 20:i]), x[i][2:5]
        return gt(low, l) and gt(c, low) and h > l and ge((c - l) / (h - l), .6) and gt(c, m[i])
    return at


def cross(up):
    def rule(x):
        a, b = ema(closes(x), 9), ema(closes(x), 21)

        def at(i):
            if not i or b[i - 1] is None:
                return False
            return ge(b[i - 1], a[i - 1]) and gt(a[i], b[i]) if up else ge(a[i - 1], b[i - 1]) and gt(b[i], a[i])
        return at
    return rule


def pullback_buy(x):
    """A regra do usuário (criterios.md): recuo até a EMA 21 acima da média de 200; IFR 14 vira para cima com o fundo entre 40 e
    50; fecha acima da máxima do candle da virada, com volume acima da média de 20 e acima das duas médias, em até 10 candles."""
    c, m21, m200, r = closes(x), ema(closes(x), 21), sma(closes(x), 200), rsi(closes(x), 14)
    signals, last_signal, was = set(), -1, False
    pullback = turn = None  # último recuo; última virada, com o recuo dela
    for i, (_, _, h, l, _, v, _) in enumerate(x):
        up = m200[i] is not None and gt(c[i], m200[i])
        now = bool(turn and up and gt(c[i], m21[i]) and gt(c[i], x[turn[0]][2]) and i - turn[1] <= 10 and turn[1] > last_signal
                   and gt(v, sum(y[5] for y in x[i - 20:i]) / 20))
        if now and not was:
            signals.add(i)
            last_signal = i
        was = now
        if up and ge(m21[i] * 1.005, l) and ge(h, m21[i] * .995):
            pullback = i
        if pullback is not None and r[i - 2] is not None and gt(r[i], r[i - 1]) and ge(r[i - 2], r[i - 1]) and ge(r[i - 1], 40) and ge(50, r[i - 1]):
            turn = (i, pullback)
    return lambda i: i in signals


def two_steps(first, second, window, after):
    """Dois passos em ordem. O candle do passo 1 é o mais recente em que ele valeu (antes do atual, se `after`), a até `window` candles.
    Só dá sinal de novo depois de o passo 1 acontecer de novo, e só no primeiro candle da sequência. Devolve a compra e o stop na
    mínima do passo 1 ao sinal."""
    memo_starts = {}

    def starts(x):
        if id(x) not in memo_starts:
            a, b, out = first(x), second(x), {}
            ref, last, was = None, -1, False
            for i in range(len(x)):
                if not after and a(i):
                    ref = i
                now = ref is not None and ref > last and i - ref <= window and b(i, ref)
                if now and not was:
                    out[i] = ref
                    last = i
                was = now
                if after and a(i):
                    ref = i
            memo_starts[id(x)] = out
        return memo_starts[id(x)]

    return (lambda x: lambda i: i in starts(x)), (lambda x: lambda i, entry: min(y[3] for y in x[starts(x)[i]:i + 1]))


def volume_over(x, i, n, mult):
    """Volume acima de `mult` vezes a média dos n candles anteriores."""
    return i >= n and gt(x[i][5], mult * sum(y[5] for y in x[i - n:i]) / n)


def turn9(x, up):
    e = ema(closes(x), 9)
    if up:
        return lambda i: i >= 2 and e[i - 2] is not None and gt(e[i], e[i - 1]) and ge(e[i - 2], e[i - 1])
    return lambda i: i >= 2 and e[i - 2] is not None and gt(e[i - 1], e[i]) and ge(e[i - 1], e[i - 2])


def setup91_confirm(x):
    e = ema(closes(x), 9)
    return lambda i, ref: gt(x[i][4], x[ref][2]) and gt(e[i], e[i - 1])


def continuous_first(x):
    e = ema(closes(x), 21)
    return lambda i: i >= 5 and e[i - 5] is not None and gt(e[i], e[i - 5]) and ge(e[i], x[i][3]) and ge(x[i][2], e[i])


def tight(x):
    fast, slow, m = atr(x, 7), atr(x, 50), sma(closes(x), 50)
    return lambda i: slow[i] is not None and ge(.75 * slow[i], fast[i]) and gt(x[i][4], m[i])


def burst(x):
    return lambda i, ref: i >= 10 and gt(x[i][4], max(y[2] for y in x[i - 10:i])) and volume_over(x, i, 20, 1.5)


def shock_buy(x):
    def at(i):
        h, l, c = x[i][2:5]
        return i >= 1 and ge((c / x[i - 1][4] - 1) * 100, 4) and volume_over(x, i, 20, 3) and h > l and ge((c - l) / (h - l), .7)
    return at


def dry_pullback(x):
    c, m = closes(x), sma(closes(x), 50)

    def at(i):
        if i < 23 or m[i] is None or i < 10 or m[i - 10] is None:
            return False
        falling = gt(c[i - 1], c[i]) and gt(c[i - 2], c[i - 1]) and gt(c[i - 3], c[i - 2])
        recent, base = sum(y[5] for y in x[i - 2:i + 1]) / 3, sum(y[5] for y in x[i - 22:i - 2]) / 20
        return falling and gt(.8 * base, recent) and gt(c[i], m[i]) and gt(m[i], m[i - 10])
    return at


def strong_buy(x):
    c, m = closes(x), sma(closes(x), 50)

    def at(i):
        index = market.get((x[i][0] - 10800) // 86400)
        return i >= 1 and index is not None and ge(-1, index) and ge((c[i] / c[i - 1] - 1) * 100, 1) and volume_over(x, i, 20, 1.2) and m[i] is not None and gt(c[i], m[i])
    return at


def above21(x):
    c, e = closes(x), ema(closes(x), 21)
    return lambda i: e[i] is not None and gt(c[i], e[i])


def low_stop(n):
    return lambda x: lambda i, entry: min(y[3] for y in x[i - n + 1:i + 1]) if i >= n - 1 else None


def risk_target(k):
    return lambda x: lambda j, entry, s: entry + k * (entry - s)


def percent(stop, target):
    return (lambda x: lambda i, entry: entry * (1 - stop / 100)), (lambda x: lambda j, entry, s: entry * (1 + target / 100))


buy91, stop91 = two_steps(lambda x: turn9(x, True), setup91_confirm, 5, True)
buy_pc, stop_pc = two_steps(continuous_first, lambda x: lambda i, ref: gt(x[i][4], x[ref][2]), 5, True)
buy_ce, _ = two_steps(tight, burst, 5, False)
buy_rv, stop_rv = two_steps(dry_pullback, lambda x: lambda i, ref: gt(x[i][4], x[i - 1][2]) and volume_over(x, i, 3, 1), 5, False)
RULES = {
    'medias-9-21': lambda: trades(cross(True), low_stop(10), no_target, cross(False), None),
    'setup-9-1': lambda: trades(buy91, stop91, no_target, lambda x: turn9(x, False), None),
    'ponto-continuo': lambda: trades(buy_pc, stop_pc, risk_target(2), never, None),
    'ifr2': lambda: trades(ifr2_buy, atr_stop(14, 3), lambda x: lambda j, entry, s: max(x[j - 1][2], x[j - 2][2]), never, 7),
    'tartarugas-20': lambda: trades(turtle_buy, atr_stop(20, 2), no_target, turtle_sell, None),
    'mola': lambda: trades(spring_buy, low_stop(1), risk_target(2), never, 15),
    'compressao': lambda: trades(buy_ce, low_stop(10), risk_target(3), never, 30),
    'choque-noticia': lambda: trades(shock_buy, low_stop(1), no_target, never, 40),
    'recuo-sem-vendedores': lambda: trades(buy_rv, stop_rv, risk_target(2), never, 20),
    'forca-dia-ruim': lambda: trades(strong_buy, atr_stop(14, 2), no_target, never, 10),
    'recuo': lambda: trades(pullback_buy, percent(4, 8)[0], percent(4, 8)[1], never, None),
    'estrategia-2': lambda: trades(above21, percent(4, 8)[0], percent(4, 8)[1], never, None),
}
if __name__ == '__main__':
    print('Papéis no universo:', len({papers[k][0] for k in used}))
    print('estratégia | operações | acerto | média % | vantagem p.p. | fator de lucro | metades | sem o melhor ano', flush=True)
    for key in sys.argv[3:] or RULES:
        show(key, RULES[key]())
