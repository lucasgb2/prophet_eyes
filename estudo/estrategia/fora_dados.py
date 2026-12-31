"""Prepara os preços dos Estados Unidos para compressao-fora.md: limpa, escolhe quem pode entrar na lista e aponta saltos suspeitos.

Uso: python3 fora_dados.py yahoo.csv base.csv
yahoo.csv: papel, AAAA-MM-DD, abertura, máxima, mínima, fechamento, volume, desdobramento (vazio se não houve), por papel e data.
base.csv: o formato de dados.ts (papel, epoch, abertura, máxima, mínima, fechamento, volume, financeiro, 0). O 0 fixo diz ao app que os
preços já vêm ajustados por desdobramento.
"""
import sys
from datetime import datetime, timezone
from itertools import groupby

import numpy as np

TOP, SPARE, WARMUP = 500, 100, 252
# Cisões que o Yahoo não ajustou, em papéis que estavam na lista: o degrau inteiro sai do preço e o volume fica, como nas da B3.
SPIN = {('ROK', '2001-07-02'), ('EFX', '2001-07-09'), ('FMC', '2002-01-02'), ('JCI', '2007-07-02'), ('MO', '2008-03-31'), ('FIS', '2008-07-03'),
        ('OVV', '2009-12-09'), ('EXPE', '2011-12-21'), ('MDLZ', '2012-10-02')}
papers, dropped, fixed = {}, 0, 0
with open(sys.argv[1]) as f:
    for s, lines in groupby((x.rstrip('\n').split(',') for x in f), key=lambda r: r[0]):
        x = []
        for _, d, o, h, l, c, v, k in lines:
            o, h, l, c, v = float(o), float(h), float(l), float(c), int(v)
            if not (o > 0 and h > 0 and l > 0 and c > 0 and v > 0):
                dropped += 1
                continue
            hi, lo = max(o, h, c), min(o, l, c)
            fixed += hi > h * 1.0001 or lo < l * .9999
            if (s, d) in SPIN:
                step = o / x[-1][4]
                x = [(a, *(p * step for p in b), w, m, fin) for a, *b, w, m, fin in x]
            x.append((d, o, hi, lo, c, v, k, c * v))
        if len(x) >= WARMUP:
            papers[s] = x
days = sorted({r[0] for x in papers.values() for r in x})
at = {d: i for i, d in enumerate(days)}
names = sorted(papers)
avg = np.zeros((len(days), len(names)), np.float32)
for j, s in enumerate(names):
    fin = np.array([r[7] for r in papers[s]])
    total = np.cumsum(fin)
    mean = (total - np.concatenate([np.zeros(20), total[:-20]])) / 20
    avg[[at[r[0]] for r in papers[s]], j] = mean
cut = -np.partition(-avg, TOP + SPARE, axis=1)[:, TOP + SPARE] if len(names) > TOP + SPARE else np.zeros(len(days))
keep = [s for j, s in enumerate(names) if (avg[:, j] > cut).any()]
print(f'{len(papers)} papéis com {WARMUP} candles ou mais, de {days[0]} a {days[-1]}; {len(keep)} entram na base; {dropped} candles sem preço ou volume; {fixed} com máxima ou mínima corrigida')
epoch = {d: int(datetime.fromisoformat(d).replace(hour=3, tzinfo=timezone.utc).timestamp()) for d in days}
with open(sys.argv[2], 'w') as out:
    for s in keep:
        for d, o, h, l, c, v, _, fin in papers[s]:
            out.write(f'{s},{epoch[d]},{o:.6g},{h:.6g},{l:.6g},{c:.6g},{v},{fin:.0f},0\n')
print('Saltos na abertura de 40% para baixo ou 70% para cima (papel, dia, abertura ÷ fechamento anterior, desdobramento no Yahoo, fechamento do dia e de 5 pregões depois ÷ fechamento anterior):')
for s in keep:
    x = papers[s]
    for i in range(1, len(x)):
        g = x[i][1] / x[i - 1][4]
        if g <= .6 or g >= 1.7:
            z = x[min(i + 5, len(x) - 1)]
            print(f'  {s} {x[i][0]} {g:.3f} [{x[i][6] or "-"}] {x[i][4] / x[i - 1][4]:.3f} {z[4] / x[i - 1][4]:.3f} vol {x[i][5] / max(1, x[i - 1][5]):.1f}x')
