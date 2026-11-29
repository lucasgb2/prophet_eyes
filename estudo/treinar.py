"""Treina e mede os modelos conforme estudo/criterios.md.  Uso: python treinar.py diario.csv"""
import sys
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression

COST, HOLD, STOP_ATR, GAIN_ATR, MIN_FIN, MIN_ROWS = 0.002, 10, 2.0, 3.0, 5e6, 252
FIRST_TEST = pd.Timestamp('2016-01-01')

d = pd.read_csv(sys.argv[1]).sort_values(['symbol', 'time'], ignore_index=True)
d['date'] = pd.to_datetime(d['time'], unit='s').dt.normalize()
ids = {k: 'ind_' + k for k in d.columns[7:-1]}   # nomes como 'rsi' também são de atributos
d = d.rename(columns=ids)
IDS = list(ids.values())
dataset_end = d['date'].max()


def features_and_labels(g):
    o, h, l, c, fin = (g[k].to_numpy(float) for k in ['open', 'high', 'low', 'close', 'financial'])
    s, n = pd.Series(c), len(g)
    r1 = s.pct_change()
    tr = np.maximum(h - l, np.maximum(abs(h - s.shift(1)), abs(l - s.shift(1))))
    atr = pd.Series(tr).rolling(14).mean()
    f = pd.DataFrame(index=g.index)
    for k in [1, 5, 10, 21, 63, 126, 252]:
        f[f'ret{k}'] = (s / s.shift(k) - 1).to_numpy()
    f['vol10'], f['vol63'] = r1.rolling(10).std().to_numpy(), r1.rolling(63).std().to_numpy()
    f['volratio'] = f['vol10'] / f['vol63']
    f['atrpct'] = (atr / s).to_numpy()
    for k in [9, 21, 50, 200]:
        f[f'sma{k}'] = (s / s.rolling(k).mean() - 1).to_numpy()
    up, down = s.diff().clip(lower=0), (-s.diff()).clip(lower=0)
    au, ad = up.ewm(alpha=1 / 14, adjust=False).mean(), down.ewm(alpha=1 / 14, adjust=False).mean()
    f['rsi'] = (au / (au + ad)).to_numpy()
    hi, lo = pd.Series(h).rolling(252).max(), pd.Series(l).rolling(252).min()
    f['pos52'] = ((s - lo) / (hi - lo)).to_numpy()
    money = pd.Series(fin)
    f['money5'] = (money.rolling(5).mean() / money.rolling(20).mean()).to_numpy()
    f['money20'] = (money.rolling(20).mean() / money.rolling(120).mean()).to_numpy()
    f['size'] = np.log1p(money.rolling(20).mean()).to_numpy()
    f['gap'] = (pd.Series(o) / s.shift(1) - 1).to_numpy()
    f['inday'] = np.where(h > l, (c - l) / np.where(h > l, h - l, 1), 0.5)

    # resultado da operação: entrada na abertura seguinte
    net = np.full(n, np.nan)
    hit = np.zeros(n)
    a, dates = atr.to_numpy(), g['date'].to_numpy()
    delisted = g['date'].iloc[-1] < dataset_end - pd.Timedelta(days=30)
    for i in range(n - 1):
        if not a[i] > 0 or (dates[i + 1] - dates[i]) > np.timedelta64(7, 'D'):
            continue
        entry = o[i + 1]
        stop, gain, last = entry - STOP_ATR * a[i], entry + GAIN_ATR * a[i], i + HOLD
        if stop <= 0:
            continue
        price = None
        for j in range(i + 1, min(last, n - 1) + 1):
            if j > i + 1 and o[j] <= stop:
                price = o[j]
            elif j > i + 1 and o[j] >= gain:
                price, hit[i] = o[j], 1
            elif l[j] <= stop:
                price = stop
            elif h[j] >= gain:
                price, hit[i] = gain, 1
            if price is not None:
                break
        if price is None:
            if last < n:
                price = c[last]
            elif delisted:
                price = c[-1]
            else:
                continue
        net[i] = price / entry - 1 - COST
    f['net'], f['hit'] = net, hit
    f['eligible'] = (np.arange(n) >= MIN_ROWS - 1) & (money.rolling(20).mean().to_numpy() >= MIN_FIN)
    f['r1'], f['above50'] = r1.to_numpy(), (f['sma50'] > 0).astype(float)
    return f


d = d.join(pd.concat([features_and_labels(g) for _, g in d.groupby('symbol', sort=False)]))
d = d[d['eligible']].copy()

# o mercado visto pelo próprio universo (média simples dos papéis elegíveis)
day = d.groupby('date').agg(m=('r1', 'mean'), breadth=('above50', 'mean'))
level = (1 + day['m'].clip(-0.2, 0.2)).cumprod()
for k in [5, 21, 63]:
    day[f'mkt{k}'] = level / level.shift(k) - 1
day['mktvol'] = day['m'].rolling(21).std()
d = d.join(day.drop(columns='m'), on='date')
d['rel21'], d['rel63'] = d['ret21'] - d['mkt21'], d['ret63'] - d['mkt63']

FEATURES = [f'ret{k}' for k in [1, 5, 10, 21, 63, 126, 252]] + ['vol10', 'vol63', 'volratio', 'atrpct', 'sma9', 'sma21', 'sma50', 'sma200',
            'rsi', 'pos52', 'money5', 'money20', 'size', 'gap', 'inday', 'breadth', 'mkt5', 'mkt21', 'mkt63', 'mktvol', 'rel21', 'rel63']
d = d.replace([np.inf, -np.inf], np.nan).dropna(subset=FEATURES + ['net']).reset_index(drop=True)
print(f'amostras {len(d)} | papéis {d.symbol.nunique()} | {d.date.min():%d/%m/%Y} a {d.date.max():%d/%m/%Y}')
print(f'qualquer dia (2012 em diante): média {d.net.mean() * 100:+.3f}% | bate o alvo {d.hit.mean() * 100:.1f}% | maior {d.net.max():.2f} menor {d.net.min():.2f}')

calendar = np.sort(d['date'].unique())
starts = pd.date_range(FIRST_TEST, d['date'].max(), freq='6MS')
d['logit'], d['arvores'], d['indicador'], d['semester'] = False, False, False, ''
score = {'logit': np.full(len(d), np.nan), 'arvores': np.full(len(d), np.nan)}
chosen = []
for start in starts:
    end = start + pd.DateOffset(months=6)
    first = np.searchsorted(calendar, np.datetime64(start))
    train = d['date'] < calendar[first - HOLD - 1]
    test = (d['date'] >= start) & (d['date'] < end)
    if not test.any():
        continue
    name = f'{start.year}.{1 if start.month == 1 else 2}'
    d.loc[test, 'semester'] = name
    X, y = d.loc[train, FEATURES].to_numpy(float), d.loc[train, 'hit'].to_numpy()
    lo, hi = np.quantile(X, 0.005, axis=0), np.quantile(X, 0.995, axis=0)
    mean, std = np.clip(X, lo, hi).mean(0), np.clip(X, lo, hi).std(0) + 1e-12
    prep = lambda m: (np.clip(m, lo, hi) - mean) / std
    Xtr, Xte = prep(X), prep(d.loc[test, FEATURES].to_numpy(float))
    for key, model in [('logit', LogisticRegression(C=0.1, max_iter=2000)),
                       ('arvores', HistGradientBoostingClassifier(max_depth=3, learning_rate=0.05, max_iter=200, min_samples_leaf=500,
                                                                 l2_regularization=1.0, early_stopping=False, random_state=1))]:
        model.fit(Xtr, y)
        cut = np.quantile(model.predict_proba(Xtr)[:, 1], 0.95)
        p = model.predict_proba(Xte)[:, 1]
        score[key][test.to_numpy()] = p
        d.loc[test, key] = p > cut
    past = d.loc[train]
    avg = {i: past.loc[past[i] > 0, 'net'].mean() for i in IDS if (past[i] > 0).sum() >= 100}
    best = max(avg, key=avg.get)
    chosen.append((name, best))
    d.loc[test, 'indicador'] = d.loc[test, best] > 0

t = d[d['semester'] != ''].copy()
t['month'] = t['date'].dt.to_period('M')
t['sameday'] = t['net'] - t.groupby('date')['net'].transform('mean')
base = t['net'].mean()
rng = np.random.default_rng(1)


def interval(sel):
    """Intervalo de 95% da vantagem, reamostrando blocos de meses inteiros (operações do mesmo mês andam juntas)."""
    a = t.groupby('month')['net'].agg(['sum', 'count'])
    s = t[sel].groupby('month')['net'].agg(['sum', 'count']).reindex(a.index, fill_value=0)
    a, s = a.to_numpy(float), s.to_numpy(float)
    idx = rng.integers(0, len(a), (5000, len(a)))
    edge = s[idx, 0].sum(1) / s[idx, 1].sum(1) - a[idx, 0].sum(1) / a[idx, 1].sum(1)
    return np.quantile(edge, [0.025, 0.975]) * 100


print(f'\nteste: {t.date.min():%m/%Y} a {t.date.max():%m/%Y} | régua "qualquer dia": {base * 100:+.3f}% por operação, alvo {t.hit.mean() * 100:.1f}%')
ruler2 = t.loc[t['indicador'], 'net'].mean()
rows = []
for key in ['indicador', 'logit', 'arvores']:
    sel = t[key]
    x = t[sel]
    per = x.groupby('semester')['net'].mean() - t.groupby('semester')['net'].mean()
    active = per.dropna()
    recent = (x.loc[x['date'] >= '2024-01-01', 'net'].mean() - t.loc[t['date'] >= '2024-01-01', 'net'].mean()) * 100
    mean, edge, ci = x['net'].mean() * 100, (x['net'].mean() - base) * 100, interval(sel)
    print(f'\n== {key}: {len(x)} operações | média {mean:+.3f}% | alvo {x.hit.mean() * 100:.1f}% | ganhos {(x.net > 0).mean() * 100:.1f}%')
    print(f'   vantagem {edge:+.3f} p.p. | IC95 [{ci[0]:+.3f}, {ci[1]:+.3f}] | contra o mesmo dia {x.sameday.mean() * 100:+.3f} p.p.')
    print(f'   semestres com vantagem: {(active > 0).sum()} de {len(per)} ({len(per) - len(active)} sem operação) | desde 2024: {recent:+.3f} p.p.')
    print('   por semestre:', ' '.join(f'{k}:{v * 100:+.2f}' if v == v else f'{k}:—' for k, v in per.items()))
    if key != 'indicador':
        checks = [mean > 0, edge >= 0.30, (active > 0).sum() / len(per) >= 0.65, x['net'].mean() > ruler2, ci[0] > 0, recent > 0]
        print('   critérios 1 a 6:', ' '.join('passa' if c else 'FALHA' for c in checks), '=>', 'APROVADO' if all(checks) else 'REPROVADO')
print('\nindicador escolhido por semestre:', ' '.join(f'{a}:{b}' for a, b in chosen))

print('\ncalibração (nota do modelo em décimos, só teste): chance prevista -> alvo real, retorno médio')
for key in ['logit', 'arvores']:
    s = pd.Series(score[key][d['semester'] != ''], index=t.index)
    q = pd.qcut(s, 10, labels=False)
    print(key, ' | '.join(f'{s[q == k].mean() * 100:.0f}->{t.hit[q == k].mean() * 100:.0f} ({t.net[q == k].mean() * 100:+.2f}%)' for k in range(10)))
