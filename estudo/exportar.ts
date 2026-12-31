/** Baixa o COTAHIST, ajusta por proventos/desdobramentos e grava um CSV com os sinais dos indicadores do app.
 *  Uso (na pasta web): npx tsx ../estudo/exportar.ts saida.csv */
import { createWriteStream } from 'node:fs';
import { readB3Zip } from '../web/src/lib/cotahist-import';
import { parseScanLine, SCAN_IDS, type ScanRow } from '../web/src/lib/scan';
import { INDICATORS } from '../web/src/lib/indicators';

const FIRST = 2012, MIN = 252;

async function main() {
  const out = createWriteStream(process.argv[2]);
  const bySymbol = new Map<string, ScanRow[]>();
  for (let y = FIRST; y <= new Date().getUTCFullYear(); y++) {
    let n = 0;
    const found = await readB3Zip(`COTAHIST_A${y}.ZIP`, (line) => {
      const r = parseScanLine(line);
      if (!r || !/^[A-Z0-9]{4}(3|4|5|6|11)$/.test(r.symbol)) return;
      n++;
      (bySymbol.get(r.symbol) ?? bySymbol.set(r.symbol, []).get(r.symbol)!).push(r);
    });
    console.log(y, found ? n : 'sem arquivo');
  }

  out.write(['symbol', 'time', 'open', 'high', 'low', 'close', 'financial', ...SCAN_IDS].join(',') + '\n');
  let checked = 0;
  const repaint = new Set<string>();
  for (const [symbol, rows] of bySymbol) {
    if (rows.length < MIN) continue;
    rows.sort((a, b) => a.time - b.time);
    const factor = new Array<number>(rows.length).fill(1);
    for (let i = rows.length - 1, f = 1; i >= 0; i--) {
      factor[i] = f;
      if (i > 0 && rows[i].dismes !== rows[i - 1].dismes) f *= rows[i].open / rows[i - 1].close;
    }
    const candles = rows.map((r, i) => ({ time: r.time, open: r.open * factor[i], high: r.high * factor[i], low: r.low * factor[i], close: r.close * factor[i], volume: r.volume / factor[i] }));
    const sigs = SCAN_IDS.map((id) => INDICATORS[id].signals(candles));
    // confere que nenhum sinal olha o futuro: recalcular com a série cortada tem de dar o mesmo
    if (checked < 40 && candles.length > 800) {
      checked++;
      for (const cut of [500, 650, 799]) SCAN_IDS.forEach((id, k) => {
        const a = INDICATORS[id].signals(candles.slice(0, cut));
        if (a.some((v, i) => i > 300 && Math.sign(v) !== Math.sign(sigs[k][i]))) repaint.add(id);
      });
    }
    candles.forEach((c, i) => out.write(
      [symbol, c.time, c.open, c.high, c.low, c.close, rows[i].financial, ...sigs.map((s) => Math.sign(s[i] ?? 0))].join(',') + '\n'));
  }
  out.end(() => { console.log('papéis conferidos:', checked, '| indicadores que mudam o passado:', [...repaint].join(' ') || 'nenhum'); process.exit(0); });
}
main();
