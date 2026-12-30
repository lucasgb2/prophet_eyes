"""Conferência independente: refaz quatro estratégias do catálogo e a regra do usuário sem usar nenhum código do app, só os
dados e o texto de criterios.md e catalogo.md. Operações, acerto, média, vantagem e fator de lucro têm de ser iguais aos do app.

Uso: python3 conferir.py scan.csv [9x21 ifr2 tartarugas mola recuo]   (sem nomes, roda as cinco)
scan.csv é o mesmo arquivo de dados.ts: papel, epoch, abertura, máxima, mínima, fechamento, volume, financeiro, dismes.
"""
import csv
import math
import re
import sys
from collections import defaultdict

COST = 0.2  # % por operação
TOP, WARMUP, GAP_DAYS = 50, 252, 15

rows = defaultdict(list)
for r in csv.reader(open(sys.argv[1])):
    if re.fullmatch(r'[A-Z0-9]{4}(3|4|5|6|11)', r[0]) and r[0] != 'IBOV11':
        rows[r[0]].append((int(r[1]), *map(float, r[2:8]), int(r[8])))

# ---------------------------------------------------------------- preços ajustados por desdobramento e grupamento
TIMES = [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50, 100]
RATIOS = [1 / k for k in TIMES] + [2 / 3, 5 / 7, 1.5] + TIMES


def adjust(x):
    """De hoje para trás: corrige o passado quando o nº de distribuição mudou e a abertura saltou. Em proporção usual muda o
    preço e a quantidade; fora delas, para baixo é cisão (só o preço) e para cima é grupamento incomum (os dois)."""
    f, q, out = 1.0, 1.0, []
    for i in range(len(x) - 1, -1, -1):
        t, o, h, l, c, v, fin, dist = x[i]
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
                if s is not None and o > s and (g is None or o < g):
                    pos = (j, t, o, s)
            elif order == 'sell':
                out.append((pos[1], t, (o / pos[2] - 1) * 100 - COST, True))
                pos = None
            order = None
            if pos:
                g = target_at(j, pos[2], pos[3])
                price = min(o, pos[3]) if l <= pos[3] else max(o, g) if g is not None and h >= g else None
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
    print(f'{name}: {n} operações, acerto {sum(r[2] > 0 for r in ops) / n:.1%}, média {sum(r[2] for r in ops) / n:+.4f}%, '
          f'vantagem {edge:+.4f} p.p., fator de lucro {wins / losses:.3f}')


def never(x):
    return lambda j: False


def no_target(x):
    return lambda j, entry, s: None


def atr_stop(n, k):
    def stop(x):
        a = atr(x, n)
        return lambda i, entry: None if a[i] is None else entry - k * a[i]
    return stop


# ---------------------------------------------------------------- as quatro regras, escritas a partir de catalogo.md
def ifr2_buy(x):
    c, r, m = closes(x), rsi(closes(x), 2), sma(closes(x), 200)
    return lambda i: r[i] is not None and m[i] is not None and 0 <= r[i] <= 25 and c[i] > m[i]


def turtle_buy(x):
    return lambda i: i >= 20 and x[i][4] > max(y[2] for y in x[i - 20:i])


def turtle_sell(x):
    return lambda j: j >= 10 and x[j][4] < min(y[3] for y in x[j - 10:j])


def spring_buy(x):
    m = sma(closes(x), 200)

    def at(i):
        if i < 20 or m[i] is None:
            return False
        low, (h, l, c) = min(y[3] for y in x[i - 20:i]), x[i][2:5]
        return l < low < c and h > l and (c - l) / (h - l) >= .6 and c > m[i]
    return at


def cross(up):
    def rule(x):
        a, b = ema(closes(x), 9), ema(closes(x), 21)

        def at(i):
            if not i or b[i - 1] is None:
                return False
            return a[i - 1] <= b[i - 1] and a[i] > b[i] if up else a[i - 1] >= b[i - 1] and a[i] < b[i]
        return at
    return rule


def pullback_buy(x):
    """A regra do usuário (criterios.md): recuo até a EMA 21 acima da média de 200; IFR 14 vira para cima com o fundo entre 40 e
    50; fecha acima da máxima do candle da virada, com volume acima da média de 20 e acima das duas médias, em até 10 candles."""
    c, m21, m200, r = closes(x), ema(closes(x), 21), sma(closes(x), 200), rsi(closes(x), 14)
    signals, last_signal, was = set(), -1, False
    pullback = turn = None  # último recuo; última virada, com o recuo dela
    for i, (_, _, h, l, _, v, _) in enumerate(x):
        up = m200[i] is not None and c[i] > m200[i]
        now = bool(turn and up and c[i] > m21[i] and c[i] > x[turn[0]][2] and i - turn[1] <= 10 and turn[1] > last_signal
                   and v > sum(y[5] for y in x[i - 20:i]) / 20)
        if now and not was:
            signals.add(i)
            last_signal = i
        was = now
        if up and l <= m21[i] * 1.005 and h >= m21[i] * .995:
            pullback = i
        if pullback is not None and r[i - 2] is not None and r[i] > r[i - 1] <= r[i - 2] and 40 <= r[i - 1] <= 50:
            turn = (i, pullback)
    return lambda i: i in signals


print('Papéis no universo:', len({papers[k][0] for k in used}))
RULES = {
    '9x21': ('Cruzamento 9 x 21', lambda: trades(cross(True), lambda x: lambda i, entry: min(y[3] for y in x[max(0, i - 9):i + 1]), no_target, cross(False), None)),
    'ifr2': ('IFR2', lambda: trades(ifr2_buy, atr_stop(14, 3), lambda x: lambda j, entry, s: max(x[j - 1][2], x[j - 2][2]), never, 7)),
    'tartarugas': ('Tartarugas 20', lambda: trades(turtle_buy, atr_stop(20, 2), no_target, turtle_sell, None)),
    'mola': ('Mola', lambda: trades(spring_buy, lambda x: lambda i, entry: x[i][3], lambda x: lambda j, entry, s: entry + 2 * (entry - s), never, 15)),
    'recuo': ('Recuo na EMA 21', lambda: trades(pullback_buy, lambda x: lambda i, entry: entry * .96, lambda x: lambda j, entry, s: entry * 1.08, never, None)),
}
for key in sys.argv[2:] or RULES:
    show(RULES[key][0], RULES[key][1]())
