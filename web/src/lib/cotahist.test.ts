import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustSplits, eventOf, kindOf, nameOf, parseDaily, parseLine, type Event, type HistRow } from './cotahist';

// linha real do arquivo da B3 (PETR4, 26/11/2026)
const REAL = '012026112602PETR4       010PETROBRAS   PN      N2   R$  000000000426100000000044000000000004232000000000428200000000043190000000004307000000000431957597000000000043533300000000186418865200000000000000009999123100000010000000000000BRPETRACNPR6230';

test('lê a linha da B3', () => {
  const r = parseLine(REAL)!;
  assert.deepEqual([r.symbol, r.open, r.high, r.low, r.close, r.volume, r.dismes], ['PETR4', 42.61, 44, 42.32, 43.19, 43533300, 230]);
  assert.equal(new Date(r.time * 1000).toISOString(), '2026-11-26T03:00:00.000Z');
});
test('ignora papel não pedido, cabeçalho e mercado fracionário', () => {
  assert.equal(parseLine(REAL, new Set(['VALE3'])), null);
  assert.equal(parseLine('00COTAHIST.2026'), null);
  assert.equal(parseLine(REAL.slice(0, 24) + '020' + REAL.slice(27)), null);
});

const row = (i: number, close: number, dismes: number, open = close): HistRow => ({ symbol: 'X', time: i * 86400, open, high: close, low: close, close, volume: 100, dismes });
test('desdobramento 1:2 ajusta o passado e dobra o volume', () => {
  const { candles, splits } = adjustSplits([row(1, 40, 1), row(2, 42, 1), row(3, 21.2, 2, 21)]);
  assert.deepEqual(candles.map((c) => c.close), [20, 21, 21.2]);
  assert.equal(candles[0].volume, 200); assert.equal(splits[0].ratio, 0.5);
});
test('cisão sai do preço, mas não mexe no volume; grupamento incomum mexe nos dois', () => {
  const spin = adjustSplits([row(1, 20.9, 203), row(2, 9, 204, 8.74)]); // LAME4 em 19/07/2021
  assert.ok(Math.abs(spin.candles[0].close - 8.74) < 1e-9, 'o fechamento anterior encosta na abertura'); assert.equal(spin.candles[0].volume, 100);
  const group = adjustSplits([row(1, 0.01, 1), row(2, 1.25, 2, 1.2)]); // 120 para 1
  assert.ok(Math.abs(group.candles[0].close - 1.2) < 1e-9); assert.equal(group.candles[0].volume, 1); assert.equal(group.splits.length, 1);
});
test('a marca de evento da B3: bonificação e cisão, sozinhas ou junto com dividendo', () => {
  const spec = (x: string) => eventOf(REAL.slice(0, 39) + x.padEnd(10) + REAL.slice(49));
  assert.deepEqual(['ON  EB  NM', 'PN  EDB N1', 'UNT EJB N2', 'PN  EBS'].map(spec), ['B', 'B', 'B', 'B']);
  assert.deepEqual(['ON  EC  NM', 'PN  EDC N1', 'ON  ERC'].map(spec), ['C', 'C', 'C']);
  assert.deepEqual(['PN      N2', 'PN  EJ  N1', 'ON  ED  EB', 'ON  EG  NM', 'ON  EBG NM', 'ON  ES', 'CI  ER'].map(spec), [null, null, null, null, null, null, null]);
  assert.equal(parseLine(REAL)!.event, null);
});
test('bonificação e cisão pequenas: valem no primeiro pregão com a marca, e só com ela', () => {
  const at = (event: Event | null, before: Event | null, from: number, to: number, dismes = 2) => adjustSplits([{ ...row(1, from, 1), event: before }, { ...row(2, to, dismes), event }]);
  const bonus = at('B', null, 39.99, 36.3); // ITUB4 em 18/10/2016: 10% em ações
  assert.ok(Math.abs(bonus.candles[0].close - 39.99 / 1.1) < 1e-9); assert.equal(bonus.candles[0].volume, 110); assert.equal(bonus.splits[0].ratio, 1 / 1.1);
  assert.deepEqual([26.45 / 34.5, 0.8, 0.83, 0.95].map((x) => 1 / at('B', null, 1, x).splits[0].ratio).map((x) => Number(x.toFixed(9))), [1.3, 1.25, 1.2, 1.05]);
  const spin = at('C', null, 10, 9.4);
  assert.ok(Math.abs(spin.candles[0].close - 9.4) < 1e-9); assert.equal(spin.candles[0].volume, 100, 'na cisão a quantidade de ações é a mesma');
  assert.equal(at('B', null, 10, 5).splits[0].ratio, 0.5, 'salto grande: continua a proporção típica');
  for (const none of [at('B', 'B', 10, 9.1), at('B', null, 10, 9.9), at('C', null, 10, 9.9), at(null, null, 10, 9.1), at('B', null, 10, 9.1, 1)]) assert.equal(none.splits.length, 0);
});
test('queda de dividendo ou tombo sem evento não são ajustados', () => {
  assert.equal(adjustSplits([row(1, 40, 1), row(2, 38, 2)]).splits.length, 0); // evento, salto pequeno
  assert.equal(adjustSplits([row(1, 40, 1), row(2, 20, 1)]).splits.length, 0); // salto grande sem evento
});
test('papel parado há semanas: a diferença de preço é do mercado, a não ser que seja grande demais', () => {
  const splits = (days: number, from: number, to: number) => adjustSplits([row(1, from, 101), row(1 + days, to, 103)]).splits.length;
  assert.equal(splits(176, 175.76, 292.44), 0); // N1SC34, de 25/03 a 17/09/2020: a ação subiu lá fora, e houve dois dividendos
  assert.equal(splits(25, 144.4, 101.74), 0);   // HALI34, em 2014
  assert.equal(splits(42, 94.9, 47.97), 1);     // EBAY34, quando o PayPal saiu do eBay
  assert.equal(splits(31, 903.95, 14.6), 1);    // ORLY34, desdobramento
  assert.equal(splits(35, 0.58, 11.5), 1);      // BTTL3, grupamento
  assert.equal(splits(15, 100, 65), 1);         // até 15 dias, vale a regra de sempre
});

// linhas reais: BDR (com código de mercado de 2026 e o de antes de 2022), ETF, FII, Fiagro, unit, ação em recuperação judicial, recibo e índice
const LINES = {
  AAPL34: '012026021234AAPL34      010APPLE       DRN ED       R$  000000000710700000000071170000000006766000000000690600000000067910000000006791000000000682009830000000000000735495000000005079702134000000000000009999123100000010000000000000BRAAPLBDR004158',
  BOVA11: '012026022414BOVA11      010ISHARES BOVACI           R$  000000001860100000000188190000000018600000000001875100000000187780000000018770000000001879030688000000000005044231000000094585145157000000000000009999123100000010000000000000BRBOVACTF003117',
  HGLG11: '012023010212HGLG11      010FII CSHG LOGCI  ER       R$  000000001621900000000162240000000016106000000001617200000000161990000000016198000000001619909492000000000000035168000000000568768871000000000000009999123100000010000000000000BRHGLGCTF004253',
  KNCA11: '012026022413KNCA11      010FIAGRO KINEACI           R$  000000000971400000000097920000000009714000000000974900000000097490000000009745000000000974906493000000000000044847000000000437248460000000000000009999123100000010000000000000BRKNCACTF006153',
  SANB11: '012026030402SANB11      010SANTANDER BRUNT          R$  000000000330300000000033500000000003283000000000332700000000033420000000003339000000000334309831000000000002727700000000009075961400000000000000009999123100000010000000000000BRSANBCDAM13172',
  OIBR3: '012026030408OIBR3       010OI          ON      N1   R$  000000000001700000000000170000000000017000000000001700000000000170000000000017000000000001800157000000000001306800000000000022215600000000000000009999123100000010000000000000BROIBRACNOR1112',
  PINE11: '012026022422PINE11      010PINE        BNS     N2   R$  000000000250100000000025510000000002501000000000253400000000025510000000002551000000000299000002000000000000000300000000000000760300000000000000009999123100000010000000000000BRPINEN01M18100',
  IBOV11: '012026030402IBOV11      010IBOVESPA    IBO/         R$  000001852250000000185225000000018522500000001852250000000185225000000000000000000000000000000044000000000000139833000000025900567425000000000000009999123100001000000000000000BRIBOVINDM18016',
};
test('o tipo de cada papel, pela especificação', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(LINES).map(([s, l]) => [s, kindOf(l)])),
    { AAPL34: 'B', BOVA11: 'F', HGLG11: 'F', KNCA11: 'F', SANB11: 'A', OIBR3: 'X', PINE11: null, IBOV11: null });
  assert.equal(kindOf(REAL), 'A');
  // antes de 2022 os BDRs vinham no lote padrão, e em 2019 alguns ETFs também: não viram ação por isso
  assert.equal(kindOf(LINES.AAPL34.slice(0, 10) + '02' + LINES.AAPL34.slice(12)), 'B');
  assert.equal(kindOf(LINES.BOVA11.slice(0, 10) + '02' + LINES.BOVA11.slice(12)), 'F');
});
test('lê a linha de qualquer papel, com o volume financeiro e o nome para a busca', () => {
  const r = parseDaily(LINES.HGLG11)!;
  assert.deepEqual([r.symbol, r.kind, r.close, r.financial], ['HGLG11', 'F', 161.99, 5687688.71]);
  assert.equal(parseDaily(LINES.PINE11), null);
  assert.deepEqual([nameOf(REAL, 'A'), nameOf(LINES.BOVA11, 'F'), nameOf(LINES.AAPL34, 'B'), nameOf(LINES.HGLG11, 'F'), nameOf(LINES.SANB11, 'A')],
    ['PETROBRAS PN', 'ISHARES BOVA ETF', 'APPLE BDR', 'FII CSHG LOG', 'SANTANDER BR UNT']);
});
