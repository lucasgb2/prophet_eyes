"""Lê um COTAHIST anual (zip) e grava o mercado à vista (TPMERC 010) em CSV. Uso: python3 -I ler_b3.py arquivo.zip saida.csv"""
import sys, zipfile, collections, datetime, io
src, out = sys.argv[1:3]
kinds, days, lines, trailer, header = collections.Counter(), set(), 0, None, None
syms = collections.defaultdict(set)
z = zipfile.ZipFile(src); names = z.namelist(); assert len(names) == 1, names
with z.open(names[0]) as f, open(out, 'w') as w:
    for raw in io.TextIOWrapper(f, encoding='latin-1', newline='\n'):
        l = raw.rstrip('\r\n'); lines += 1
        if l.startswith('00'): header = l[:45]; continue
        if l.startswith('99'): trailer = l[:45]; continue
        if l[24:27] != '010' or len(l) < 245: continue
        y, m, d = int(l[2:6]), int(l[6:8]), int(l[8:10])
        t = int(datetime.datetime(y, m, d, 3, tzinfo=datetime.timezone.utc).timestamp())
        f1 = int(l[210:217]) or 1
        p = lambda a, b: repr(int(l[a:b]) / 100 / f1)
        s, bdi = l[12:24].strip(), l[10:12]
        kinds[bdi] += 1; syms[bdi].add(s); days.add((y, m, d))
        w.write(','.join([s, str(t), p(56, 69), p(69, 82), p(82, 95), p(108, 121), str(int(l[152:170])), repr(int(l[170:188]) / 100), str(int(l[242:245])), bdi, l[230:242].strip(), l[39:49].strip().replace(',', ' '), l[27:39].strip().replace(',', ' '), str(f1), l[52:56].strip()]) + '\n')
print(src[-9:-4], 'linhas', lines, 'fim de arquivo', trailer[31:42] if trailer else None, 'pregões', len(days), 'de', min(days), 'a', max(days))
print('   ', '  '.join(f'{k}: {len(syms[k])} papéis/{v}' for k, v in sorted(kinds.items(), key=lambda x: -x[1])[:14]))
