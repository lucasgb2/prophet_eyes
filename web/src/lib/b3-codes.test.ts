import test from 'node:test';
import assert from 'node:assert/strict';
import { chainOf, previousCode, related, type Edge, type Link } from './b3-codes';

const at = (symbol: string, price: number, financial: number, kind: Edge['kind'] = 'A'): Edge => ({ symbol, price, financial, kind });

test('acha de qual código o papel veio (casos reais da B3)', () => {
  assert.equal(previousCode(at('EMBJ3', 88.55, 420e6), [at('EMBR3', 86.99, 380e6), at('GEPA4', 40, 1e5)]), 'EMBR3');
  assert.equal(previousCode(at('AUAU3', 4, 12e6), [at('PETZ3', 4.39, 20e6)]), 'PETZ3', 'a incorporação mudou um pouco o preço');
  assert.equal(previousCode(at('INBR34', 50, 70e6, 'B'), [at('INBR32', 48.6, 150e6, 'B')]), 'INBR32', 'BDR que mudou de nível');
  assert.equal(previousCode(at('FVBI11', 98, 3e5, 'F'), [at('FVBI11B', 100, 1e5, 'F')]), 'FVBI11B');
  // havendo dois, vale a mesma raiz, e não o preço mais perto
  assert.equal(previousCode(at('SNSL3', 9, 5e4), [at('DOCA3', 9, 5e4), at('SNSL3M', 8.6, 5e4)]), 'SNSL3M');
});
test('não liga papéis diferentes', () => {
  assert.equal(previousCode(at('NOVA3', 20, 5e6), [at('VELH3', 10, 5e6)]), null, 'preço longe');
  assert.equal(previousCode(at('NOVA3', 10, 5e6), [at('VELH3', 10, 5e3)]), null, 'volume de outra ordem');
  assert.equal(previousCode(at('NOVA3', 10, 5e6), [at('VELH4', 10, 5e6)]), null, 'outra classe de outra empresa');
  assert.equal(previousCode(at('NOVO11', 10, 5e6, 'F'), [at('VELH11', 10, 5e6, 'F')]), null, 'dois fundos de raízes diferentes');
  assert.equal(previousCode(at('NOVA3', 10, 5e6), []), null);
  assert.ok(!related(at('PETR4', 1, 1), at('PETR4', 1, 1)));
});
test('código que some e volta: liga se for líquido', () => {
  const natu = { ...at('NATU3', 11, 49e6), middle: true }, ntco = at('NTCO3', 11.2, 71e6);
  assert.equal(previousCode(natu, [ntco]), 'NTCO3');
  assert.equal(previousCode(at('NTCO3', 38, 540e6), [{ ...at('NATU3', 37.8, 153e6), middle: true }]), 'NATU3');
  assert.equal(previousCode({ ...at('CTKA3', 20, 17e3), middle: true }, [at('PEAB3', 18.5, 35e3)]), null, 'quase não negociam: some e volta por falta de negócio');
  assert.equal(previousCode(at('PTNT3', 9, 5e3), [{ ...at('MLFT3', 9, 27e3), middle: true }]), null);
  assert.equal(previousCode(at('EPAR3', 8, 9e3), [at('BTTL3', 8.1, 8e3)]), 'BTTL3', 'na estreia e no fim de verdade, o volume pequeno não atrapalha');
});
test('a série de um papel junta todos os códigos, partindo de qualquer um', () => {
  const links: Link[] = [{ symbol: 'BHIA3', previous: 'VIIA3', since: 300 }, { symbol: 'VIIA3', previous: 'VVAR3', since: 200 }, { symbol: 'EMBJ3', previous: 'EMBR3', since: 400 }];
  const all = [{ symbol: 'VVAR3', from: -Infinity, until: 200 }, { symbol: 'VIIA3', from: 200, until: 300 }, { symbol: 'BHIA3', from: 300, until: Infinity }];
  for (const s of ['VVAR3', 'VIIA3', 'BHIA3']) assert.deepEqual(chainOf(s, links), all);
  assert.deepEqual(chainOf('PETR4', links), [{ symbol: 'PETR4', from: -Infinity, until: Infinity }]);
  // foi e voltou: as duas vidas do código, com a outra no meio
  const back: Link[] = [{ symbol: 'NTCO3', previous: 'NATU3', since: 200 }, { symbol: 'NATU3', previous: 'NTCO3', since: 500 }];
  const natu = [{ symbol: 'NATU3', from: -Infinity, until: 200 }, { symbol: 'NTCO3', from: 200, until: 500 }, { symbol: 'NATU3', from: 500, until: Infinity }];
  for (const s of ['NATU3', 'NTCO3']) assert.deepEqual(chainOf(s, back), natu);
  // virou outro e o código voltou para outra empresa: as duas séries não se emendam
  const reused: Link[] = [{ symbol: 'SIMH3', previous: 'JSLG3', since: 200 }, { symbol: 'JSLG3', previous: '', since: 260 }];
  assert.deepEqual(chainOf('SIMH3', reused), [{ symbol: 'JSLG3', from: -Infinity, until: 200 }, { symbol: 'SIMH3', from: 200, until: Infinity }]);
  assert.deepEqual(chainOf('JSLG3', reused), [{ symbol: 'JSLG3', from: 260, until: Infinity }]);
});
