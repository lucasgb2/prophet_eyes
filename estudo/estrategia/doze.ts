/** As doze estratégias da biblioteca: as dez prontas e as duas do usuário. */
import { EXAMPLE_NAME, EXAMPLE_STRATEGY, type Strategy } from '../../web/src/lib/strategy';
import { CATALOG } from '../../web/src/lib/strategy-catalog';

export const TWELVE: { key: string; name: string; def: Strategy }[] = [
  ...CATALOG.map(({ key, name, def }) => ({ key, name, def })),
  { key: 'recuo', name: EXAMPLE_NAME, def: EXAMPLE_STRATEGY },
  { key: 'estrategia-2', name: 'Estratégia 2', def: { steps: [{ conds: [{ t: 'above_ma', ma: 'ema', n: 21 }] }], window: 10, exit: { stopPct: 4, targetPct: 8, maxBars: null } } },
];
