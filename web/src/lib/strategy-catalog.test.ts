import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CATALOG, templateOf } from './strategy-catalog';
import { validateStrategy } from './strategy';
import { describeStrategy } from './strategy-text';

test('catálogo: 5 clássicas e 5 autorais, todas válidas e já na forma normalizada', () => {
  assert.deepEqual([CATALOG.filter((t) => t.group === 'classica').length, CATALOG.filter((t) => t.group === 'autoral').length], [5, 5]);
  assert.equal(new Set(CATALOG.map((t) => t.key)).size, 10); assert.equal(new Set(CATALOG.map((t) => t.name)).size, 10);
  for (const t of CATALOG) {
    const v = validateStrategy(t.def);
    assert.ok(v.ok, `${t.key}: ${!v.ok && v.error}`);
    assert.equal(JSON.stringify(v.ok && v.value), JSON.stringify(t.def), `${t.key}: a identidade é o JSON normalizado`);
    assert.ok(t.name.length <= 60 && t.idea && t.origin);
  }
  assert.equal(templateOf('mola')?.name, 'Mola: falso rompimento de fundo'); assert.equal(templateOf('nada'), null); assert.equal(templateOf(null), null);
});

/** As regras foram fixadas em estudo/estrategia/catalogo.md antes dos testes. Mudar uma delas depois do resultado é trapaça. */
test('catálogo: as definições são as que foram registradas', () => {
  const got = Object.fromEntries(CATALOG.map((t) => [t.key, describeStrategy(t.def)]));
  assert.deepEqual(got, {
    'medias-9-21': ['Passo 1: EMA 9 cruzou a EMA 21 para cima.', 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss na mínima dos últimos 10 candles, venda se EMA 9 cruzou a EMA 21 para baixo.'],
    'setup-9-1': ['Passo 1: EMA 9 virou para cima.', 'Passo 2: fechamento acima da máxima do candle do passo 1 e EMA 9 subindo (acima do valor de 1 candle antes).', 'Os passos acontecem nessa ordem, em até 5 candles do primeiro ao último.', 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss na mínima da montagem (do passo 1 ao sinal), venda se EMA 9 virou para baixo.'],
    'ponto-continuo': ['Passo 1: EMA 21 subindo (acima do valor de 5 candles antes) e o candle tocou na EMA 21.', 'Passo 2: fechamento acima da máxima do candle do passo 1.', 'Os passos acontecem nessa ordem, em até 5 candles do primeiro ao último.', 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss na mínima da montagem (do passo 1 ao sinal), stop gain a 2× o risco.'],
    ifr2: ['Passo 1: IFR 2 entre 0 e 25 e fechamento acima da média simples 200.', 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss a 3× o ATR 14 abaixo da entrada, venda na máxima dos 2 candles anteriores (o alvo anda a cada candle), prazo de 7 candles.'],
    'tartarugas-20': ['Passo 1: fechamento acima da máxima dos 20 candles anteriores.', 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss a 2× o ATR 20 abaixo da entrada, venda se fechamento abaixo da mínima dos 10 candles anteriores.'],
    mola: ['Passo 1: furou a mínima dos 20 candles anteriores e fechou de volta acima dela e fechamento nos 40% de cima da faixa do candle e fechamento acima da média simples 200.', 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss na mínima do candle do sinal, stop gain a 2× o risco, prazo de 15 candles.'],
    compressao: ['Passo 1: volatilidade apertada: ATR 7 de até 0,75× o ATR 50 e fechamento acima da média simples 50.', 'Passo 2: fechamento acima da máxima dos 10 candles anteriores e volume acima de 1,5× a média dos 20 candles anteriores.', 'Os passos acontecem nessa ordem, em até 5 candles do primeiro ao último.', 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss na mínima dos últimos 10 candles, stop gain a 3× o risco, prazo de 30 candles.'],
    'choque-noticia': ['Passo 1: candle com alta de 4% ou mais e volume acima de 3× a média dos 20 candles anteriores e fechamento nos 30% de cima da faixa do candle.', 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss na mínima do candle do sinal, prazo de 40 candles.'],
    'recuo-sem-vendedores': ['Passo 1: 3 fechamentos seguidos em queda e volume médio dos últimos 3 candles abaixo de 0,8× a média dos 20 anteriores e fechamento acima da média simples 50 e média simples 50 subindo (acima do valor de 10 candles antes).', 'Passo 2: fechamento acima da máxima do candle anterior e volume acima de 1× a média dos 3 candles anteriores.', 'Os passos acontecem nessa ordem, em até 5 candles do primeiro ao último.', 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss na mínima da montagem (do passo 1 ao sinal), stop gain a 2× o risco, prazo de 20 candles.'],
    'forca-dia-ruim': ['Passo 1: BOVA11 com queda de 1% ou mais no dia e candle com alta de 1% ou mais e volume acima de 1,2× a média dos 20 candles anteriores e fechamento acima da média simples 50.', 'Sinal no fechamento do último passo; compra na abertura seguinte. Saída: stop loss a 2× o ATR 14 abaixo da entrada, prazo de 10 candles.'],
  });
  // e o que as frases não mostram: qualquer número diferente muda esta soma
  assert.equal(createHash('sha1').update(JSON.stringify(CATALOG.map((t) => [t.key, t.def]))).digest('hex').slice(0, 16), '74df7a6dda69716f');
});
