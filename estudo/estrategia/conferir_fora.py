"""Conferência independente de fora.ts: a Compressão nos Estados Unidos refeita só com os dados e o texto de compressao-fora.md.
Operações, acerto, média, vantagem, fator de lucro e períodos têm de ser iguais aos do app.

Uso: python3 conferir_fora.py base.csv [quantas por dia]
"""
import sys
from datetime import datetime, timezone
from itertools import groupby

import numpy as np

COST, GAP, WARMUP, TOP = .2, 15 * 86400, 252, int(sys.argv[2]) if len(sys.argv) > 2 else 500
EPS = 1e-9


def gt(a, b):
    return a - b > EPS * abs(b)


# ---------------------------------------------------------------- papéis; quem some por mais de 15 dias volta como outro
papers = []
with open(sys.argv[1]) as f:
    for s, lines in groupby((x.rstrip('\n').split(',') for x in f), key=lambda r: r[0]):
        x = np.array([[float(v) for v in r[1:8]] for r in lines])
        cut = [0, *(np.flatnonzero(np.diff(x[:, 0]) > GAP) + 1), len(x)]
        papers += [x[a:b] for a, b in zip(cut, cut[1:]) if b - a >= WARMUP]
days = np.unique(np.concatenate([x[:, 0] for x in papers]))
rows = [np.searchsorted(days, x[:, 0]) for x in papers]
D, P = len(days), len(papers)

# ---------------------------------------------------------------- as TOP de cada dia, pelo financeiro médio de 20 pregões
money = np.full((D, P), -1.0)
for k, (x, r) in enumerate(zip(papers, rows)):
    c = np.cumsum(np.concatenate([[0], x[:, 6]]))
    avg = np.full(len(x), -1.0)
    avg[19:] = (c[20:] - c[:-20]) / 20
    money[r[WARMUP - 1:], k] = avg[WARMUP - 1:]
order = np.argsort(-money, axis=1, kind='stable')[:, :TOP]
listed = np.zeros((D, P), bool)
np.put_along_axis(listed, order, True, axis=1)
listed &= money > 0
del money, order

# ---------------------------------------------------------------- matrizes da régua: quem se compra em cada dia e quanto vale depois
buy_open, sell_open, last_close = (np.full((D, P), np.nan) for _ in range(3))
for k, (x, r) in enumerate(zip(papers, rows)):
    ok = listed[r, k]
    buy_open[r[1:], k] = np.where(ok[:-1], x[1:, 1], np.nan)
    c = np.full(D, np.nan)
    c[r] = x[:, 4]
    seen = np.maximum.accumulate(np.where(np.isnan(c), -1, np.arange(D)))
    last_close[:, k] = np.where(seen >= 0, c[seen], np.nan)
    sell_open[:, k] = last_close[:, k]
    sell_open[r, k] = x[:, 1]


def ruler(a, b, at_open):
    who = ~np.isnan(buy_open[a])
    return ((sell_open if at_open else last_close)[b, who] / buy_open[a, who] - 1).mean() * 100 - COST


# ---------------------------------------------------------------- a regra
def wilder(tr, n):
    out, a = np.full(len(tr), np.nan), tr[:n].mean()
    out[n - 1] = a
    for i in range(n, len(tr)):
        a = (a * (n - 1) + tr[i]) / n
        out[i] = a
    return out


def before(v, n, fn):
    """fn dos n valores anteriores a cada candle."""
    out = np.full(len(v), np.nan)
    out[n:] = fn(np.lib.stride_tricks.sliding_window_view(v, n)[:-1], axis=1)
    return out


ops = []
for k, (x, r) in enumerate(zip(papers, rows)):
    ok = listed[r, k]
    if not ok.any():
        continue
    _, o, h, l, c, v, _ = x.T
    tr = np.concatenate([[h[0] - l[0]], np.maximum(h[1:], c[:-1]) - np.minimum(l[1:], c[:-1])])
    mean50 = np.full(len(c), np.nan)
    mean50[49:] = np.lib.stride_tricks.sliding_window_view(c, 50).mean(axis=1)
    fast, slow = wilder(tr, 7), wilder(tr, 50)
    with np.errstate(invalid='ignore'):
        tight = ~gt(fast, .75 * slow) & ~np.isnan(slow) & gt(c, mean50)
        burst = gt(c, before(h, 10, np.max)) & gt(v, 1.5 * before(v, 20, np.mean))
    low10 = np.concatenate([np.full(9, np.nan), np.lib.stride_tricks.sliding_window_view(l, 10).min(axis=1)])
    ref, last, was, signal = None, -1, False, np.zeros(len(c), bool)
    for i in range(len(c)):
        if tight[i]:
            ref = i
        now = ref is not None and ref > last and i - ref <= 5 and burst[i]
        if now and not was:
            signal[i], last = True, i
        was = now
    pos = pending = None
    for i in range(len(c)):
        if pending == 'buy':
            stop = low10[i - 1]
            if not np.isnan(stop) and gt(o[i], stop):
                pos = (i, o[i], stop, o[i] + 3 * (o[i] - stop))
        elif pending == 'sell':
            ops.append((r[pos[0]], r[i], (o[i] / pos[1] - 1) * 100 - COST, True))
            pos = None
        pending = None
        if pos:
            price = min(o[i], pos[2]) if not gt(l[i], pos[2]) else max(o[i], pos[3]) if gt(h[i], pos[3]) else None
            if price is not None:
                ops.append((r[pos[0]], r[i], (price / pos[1] - 1) * 100 - COST, False))
                pos = None
        if pos:
            if i - pos[0] + 1 >= 30:
                pending = 'sell'
        elif signal[i] and ok[i]:
            pending = 'buy'
    if pos:
        ops.append((r[pos[0]], r[-1], (c[-1] / pos[1] - 1) * 100 - COST, False))

ret = np.array([q[2] for q in ops])
edge = ret - np.array([ruler(a, b, z) for a, b, _, z in ops])
year = np.array([datetime.fromtimestamp(days[q[0]] - 10800, timezone.utc).year for q in ops])
print(f'{len(ops)} operações | acerto {(ret > 0).mean():.1%} | média {ret.mean():+.4f} | vantagem {edge.mean():+.4f} | fator {ret[ret > 0].sum() / -ret[ret <= 0].sum():.3f}')
for a, b in ((2001, 2007), (2008, 2013), (2014, 2019), (2020, 2026)):
    m = (year >= a) & (year <= b)
    print(f'{a}–{b}: {m.sum()} | média {ret[m].mean():+.4f} | vantagem {edge[m].mean():+.4f}')
