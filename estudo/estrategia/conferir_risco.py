"""Conferência independente do estudo de risco: as carteiras de risco.md refeitas sem nenhum código do app nem de risco.ts, só com os
dados, os textos e as regras já refeitas em conferir.py. Retorno ao ano e queda máxima têm de ser iguais aos de risco.ts.

Uso: python3 conferir_risco.py base.csv mercado.csv ibov.csv cdi.csv [mensal | chaves das estratégias]
     python3 conferir_risco.py base.csv mercado.csv ibov.csv cdi.csv stop [chaves]     (stop-no-fechamento.md, por operação)
"""
import csv
import sys
from bisect import bisect_left, bisect_right
from collections import defaultdict
from datetime import date, datetime, timezone

import conferir as C

conferir_trades, C.trades = C.trades, lambda *rule: rule  # as regras devolvem compra, stop, alvo, venda e prazo
iso = lambda t: datetime.fromtimestamp(t - 10800, timezone.utc).strftime('%Y-%m-%d')
papers, eligible = C.papers, C.eligible
days = sorted({y[0] for k in C.used for y in papers[k][1]})
dates = [iso(t) for t in days]
place = {t: d for d, t in enumerate(days)}

# CDI: o que 1 real vale na manhã de cada pregão
rates = [(r[0], float(r[1])) for r in csv.reader(open(sys.argv[4])) if r]
grown = [1.0]
for _, v in rates:
    grown.append(grown[-1] * (1 + v / 100))
rate_days = [d for d, _ in rates]
cdi = [grown[bisect_left(rate_days, d)] for d in dates]

# Ibovespa acima da média de 200 fechamentos, com o último que houver
ib = [(r[0], float(r[4])) for r in csv.reader(open(sys.argv[3])) if r]
ib_days, ib_close = [d for d, _ in ib], [c for _, c in ib]
up, ibov = [], []
for d in dates:
    j = bisect_right(ib_days, d)
    up.append(j >= 200 and C.gt(ib_close[j - 1], sum(ib_close[j - 200:j]) / 200))
    ibov.append(ib_close[j - 1])

cuts = [bisect_right(dates, d) - 1 for d in ('2000-12-31', '2012-12-31', '2020-12-31', '2026-12-31')]
SPANS = [(cuts[0], cuts[1]), (cuts[1], cuts[2]), (cuts[2], cuts[3]), (cuts[0], cuts[3])]


def show(name, e):
    out = []
    for a, z in SPANS:
        years = (date.fromisoformat(dates[z]) - date.fromisoformat(dates[a])).days / 365.25
        fall, peak = 0, 0
        for v in e[a:z + 1]:
            peak = max(peak, v)
            fall = max(fall, 1 - v / peak)
        out.append(f'{((e[z] / e[a]) ** (1 / years) - 1) * 100:.2f} ({fall * 100:.2f})')
    print(f'{name:<34}', ' | '.join(out), flush=True)


def money(x, i):
    return sum(y[6] for y in x[i - 19:i + 1]) / 20


def portfolio(rule, only_up=False, same_risk=False):
    """Dez vagas de 10% do patrimônio da véspera, ou menos quando o stop é longe (`same_risk`); caixa no CDI."""
    buy, stop, target, sell, max_bars = rule
    book = {}
    signals = defaultdict(list)
    for k in C.used:
        x = papers[k][1]
        b = buy(x)
        ok = [b(i) for i in range(len(x))]
        book[k] = (x, stop(x), target(x), sell(x))
        for i in sorted(eligible[k]):
            if ok[i] and not (i and ok[i - 1]) and i + 1 < len(x):
                signals[place[x[i][0]]].append((-money(x, i), k, i))
    cash, held, equity, orders = 100.0, {}, [], defaultdict(list)  # held: papel -> [candle, entrada, preço, pago, cotas, stop, sai]
    for d in range(len(days)):
        if d:
            cash *= cdi[d] / cdi[d - 1]
        before = equity[-1] if d else cash
        for k in [k for k, p in held.items() if p[6]]:
            x, p = book[k][0], held[k]
            if x[p[0] + 1][0] == days[d]:
                cash += p[4] * x[p[0] + 1][1] - .002 * p[3]
                del held[k]
        for _, k, i in sorted(orders.pop(d, [])):
            x, stop_at, target_at, _ = book[k]
            o = x[i + 1][1]
            s = stop_at(i, o)
            g = target_at(i + 1, o, s) if s is not None else None
            if s is None or not C.gt(o, s) or (g is not None and not C.gt(g, o)) or len(held) >= 10:
                continue
            share = min(.10, .005 / ((o - s) / o)) if same_risk else .10
            paid = min(share * before, cash)
            if paid > 1e-9:
                cash -= paid
                held[k] = [i, i + 1, o, paid, paid / o, s, False]
        for k in list(held):
            p, (x, _, target_at, sell_at) = held[k], book[k]
            if p[0] + 1 >= len(x) or x[p[0] + 1][0] != days[d]:
                continue
            p[0] += 1
            i = p[0]
            _, o, h, l, c = x[i][:5]
            g = target_at(i, p[2], p[5])
            price = min(o, p[5]) if C.ge(p[5], l) else max(o, g) if g is not None and C.gt(h, g) else c if i == len(x) - 1 else None
            if price is not None:
                cash += p[4] * price - .002 * p[3]
                del held[k]
            else:
                p[6] = sell_at(i) or bool(max_bars and i - p[1] + 1 >= max_bars)
        for s in signals.get(d, []):
            if s[1] not in held and (up[d] or not only_up):
                orders[place[book[s[1]][0][s[2] + 1][0]]].append(s)
        equity.append(cash + sum(p[4] * book[k][0][p[0]][4] for k, p in held.items()))
    return equity


def monthly(strong, only_up):
    """No fim do mês, as 10 que mais subiram em 12 meses sem contar o último (ou todas), em partes iguais, na abertura seguinte."""
    ends = [d for d in range(len(days) - 1) if dates[d][:7] != dates[d + 1][:7]]
    times = {k: [y[0] for y in papers[k][1]] for k in C.used}

    def price(k, d, col):
        i = bisect_right(times[k], days[d]) - 1
        y = papers[k][1][i]
        return y[1] if col == 'open' and y[0] == days[d] else y[4]

    def near(k, d):
        i = bisect_right(times[k], days[d]) - 1
        return papers[k][1][i][4] if i >= 0 and days[d] - times[k][i] <= 10 * 86400 else None

    cash, held, equity = 100.0, {}, []
    for d in range(len(days)):
        if d:
            cash *= cdi[d] / cdi[d - 1]
        if d - 1 in ends and ends.index(d - 1) >= 12:
            t = ends.index(d - 1)
            score = {}
            for k in C.used:
                i = bisect_left(times[k], days[d - 1])
                if i < len(times[k]) and times[k][i] == days[d - 1] and i in eligible[k]:
                    a, b = near(k, ends[t - 12]), near(k, ends[t - 1])
                    if a and b:
                        score[k] = b / a
            chosen = (sorted(score, key=score.get, reverse=True)[:10] if strong else list(score)) if up[d - 1] or not only_up else []
            worth = {k: q * price(k, d, 'open') for k, q in held.items()}
            total = cash + sum(worth.values())
            want = {k: total / len(chosen) for k in chosen}
            cost = .001 * sum(abs(want.get(k, 0) - worth.get(k, 0)) for k in set(want) | set(worth))
            held = {k: v * (1 - cost / total) / price(k, d, 'open') for k, v in want.items()}
            cash = 0 if chosen else total - cost
        equity.append(cash + sum(q * price(k, d, 'close') for k, q in held.items()))
    return equity


def stop_at_close(rule):
    """Médias por operação, em cada período, vendendo no preço do stop e no fechamento do dia em que ele é tocado."""
    buy, stop, target, sell, max_bars = rule
    sums = [[0, 0.0, 0.0] for _ in range(3)]
    for k in C.used:
        x = papers[k][1]
        b, stop_at, target_at, sell_at = buy(x), stop(x), target(x), sell(x)
        ok = [b(i) for i in range(len(x))]
        i = 0
        while i < len(x) - 1:
            if not (ok[i] and not (i and ok[i - 1]) and i in eligible[k]):
                i += 1
                continue
            o = x[i + 1][1]
            s = stop_at(i, o)
            g = target_at(i + 1, o, s) if s is not None else None
            if s is None or not C.gt(o, s) or (g is not None and not C.gt(g, o)):
                i += 1
                continue
            entry = j = i + 1
            while True:
                _, a, h, l, c = x[j][:5]
                g = target_at(j, o, s)
                if C.ge(s, l):
                    touch, late = min(a, s), c
                    break
                if g is not None and C.gt(h, g):
                    touch = late = max(a, g)
                    break
                if j == len(x) - 1:
                    touch = late = c
                    break
                if sell_at(j) or (max_bars and j - entry + 1 >= max_bars):
                    j += 1
                    touch = late = x[j][1]
                    break
                j += 1
            d = place[x[entry][0]]
            for n, (p, q) in enumerate(SPANS[:3]):
                if p < d <= q:
                    sums[n][0] += 1
                    sums[n][1] += (touch / o - 1) * 100 - C.COST
                    sums[n][2] += (late / o - 1) * 100 - C.COST
            i = j  # o candle da saída já pode dar outro sinal
    return ' | '.join(f'{n} {a / n:+.3f} -> {b / n:+.3f}' for n, a, b in sums)


if __name__ == '__main__':
    what = sys.argv[5:] or ['mensal', *C.RULES]
    if what[0] == 'stop':
        print('operações, média no toque -> no fechamento, em 2001–2012 | 2013–2020 | 2021–2026')
        for key in what[1:] or C.RULES:
            print(f'{key:<22}', stop_at_close(C.RULES[key]()), flush=True)
        sys.exit()
    print('retorno ao ano (queda máxima) em 2001–2012 | 2013–2020 | 2021–2026 | 26 anos')
    if 'mensal' in what:
        show('CDI', cdi)
        show('Ibovespa', ibov)
        show('fortes com filtro', monthly(True, True))
        show('50 com filtro', monthly(False, True))
        show('fortes sem filtro', monthly(True, False))
    for key in what:
        if key in C.RULES:
            rule = C.RULES[key]()
            show(f'{key}', portfolio(rule))
            show(f'{key}, filtro', portfolio(rule, only_up=True))
            show(f'{key}, risco igual', portfolio(rule, same_risk=True))
