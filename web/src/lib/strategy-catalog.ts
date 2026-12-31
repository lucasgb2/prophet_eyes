/**
 * Estratégias prontas: 5 clássicas e 5 autorais. As definições foram gravadas em estudo/estrategia/catalogo.md antes de
 * qualquer teste e não mudam depois do resultado: uma variação é outra estratégia (use "Duplicar" no app).
 */
import type { Strategy } from './strategy';

export type StrategyGroup = 'classica' | 'autoral';
export type Template = {
  key: string; name: string; group: StrategyGroup; family: string;
  idea: string; origin: string;
  /** O que difere da forma como é ensinada. */
  adapted: string | null;
  def: Strategy;
};

/** Saída sem nada marcado: cada estratégia acrescenta só o que usa. */
const NONE = { stopPct: null, targetPct: null, maxBars: null };
const CLOSE_NOT_ORDER = 'O ensino original compra por ordem na máxima do candle; aqui o app espera o fechamento acima dela e compra na abertura seguinte.';

export const CATALOG: Template[] = [
  {
    key: 'medias-9-21', name: 'Cruzamento de médias 9 × 21', group: 'classica', family: 'Tendência',
    idea: 'A média rápida passar a lenta marca o começo de uma tendência; o cruzamento contrário marca o fim.',
    origin: 'O primeiro sistema de quase toda cartilha de análise técnica.',
    adapted: 'O stop na mínima de 10 candles não faz parte de todas as cartilhas: muitas saem só no cruzamento.',
    def: {
      steps: [{ conds: [{ t: 'ma_cross_up', ma: 'ema', n: 9, slow: 21 }] }], window: 1,
      exit: { ...NONE, stop: { t: 'low', n: 10 }, when: [{ t: 'ma_cross_down', ma: 'ema', n: 9, slow: 21 }] },
    },
  },
  {
    key: 'setup-9-1', name: 'Setup 9.1 (Larry Williams)', group: 'classica', family: 'Tendência',
    idea: 'A média de 9 que vinha caindo e vira para cima mostra a troca de mãos; o rompimento da máxima confirma.',
    origin: 'O setup de média de 9 mais ensinado no Brasil, atribuído a Larry Williams.',
    adapted: CLOSE_NOT_ORDER,
    def: {
      steps: [{ conds: [{ t: 'ma_turn_up', ma: 'ema', n: 9 }] }, { conds: [{ t: 'break_ref_high' }, { t: 'ma_rising', ma: 'ema', n: 9, k: 1 }] }], window: 5,
      exit: { ...NONE, stop: { t: 'setup' }, when: [{ t: 'ma_turn_down', ma: 'ema', n: 9 }] },
    },
  },
  {
    key: 'ponto-continuo', name: 'Ponto Contínuo (média de 21)', group: 'classica', family: 'Retração',
    idea: 'Em tendência de alta, a média de 21 funciona como suporte móvel: quem perdeu a alta compra no recuo até ela.',
    origin: 'Recuo até a média de 21, das escolas brasileiras de análise técnica.',
    adapted: `${CLOSE_NOT_ORDER} O alvo de 2 vezes o risco também é escolha do app: as fontes não dão alvo fixo.`,
    def: {
      steps: [{ conds: [{ t: 'ma_rising', ma: 'ema', n: 21, k: 5 }, { t: 'touch_ma', ma: 'ema', n: 21, tolPct: 0 }] }, { conds: [{ t: 'break_ref_high' }] }], window: 5,
      exit: { ...NONE, stop: { t: 'setup' }, target: { t: 'r', k: 2 } },
    },
  },
  {
    key: 'ifr2', name: 'IFR2 (retorno rápido)', group: 'classica', family: 'Retorno à média',
    idea: 'Quedas muito curtas dentro de uma tendência de alta costumam ser exagero e voltam em poucos dias.',
    origin: 'RSI de 2 períodos de Larry Connors, popularizado no Brasil como IFR2.',
    adapted: 'O original não usa stop. Aqui há um bem largo, de 3 vezes o ATR 14, porque sem ele poucas perdas enormes comem os ganhos.',
    def: {
      steps: [{ conds: [{ t: 'rsi_range', n: 2, from: 0, to: 25 }, { t: 'above_ma', ma: 'sma', n: 200 }] }], window: 1,
      exit: { ...NONE, maxBars: 7, stop: { t: 'atr', n: 14, k: 3 }, target: { t: 'high', n: 2 } },
    },
  },
  {
    key: 'tartarugas-20', name: 'Rompimento de 20 dias (Tartarugas)', group: 'classica', family: 'Tendência',
    idea: 'Grandes movimentos começam rompendo o canal: muitas perdas pequenas são pagas por poucos ganhos grandes.',
    origin: 'Canal de Richard Donchian e Sistema 1 das Tartarugas, de Richard Dennis.',
    adapted: 'Só na compra, sem aumentar a posição e sem a regra de pular o sinal depois de um ganho.',
    def: {
      steps: [{ conds: [{ t: 'break_high', n: 20 }] }], window: 1,
      exit: { ...NONE, stop: { t: 'atr', n: 20, k: 2 }, when: [{ t: 'break_low', n: 10 }] },
    },
  },
  {
    key: 'mola', name: 'Mola: falso rompimento de fundo', group: 'autoral', family: 'Reversão',
    idea: 'Abaixo do fundo de 20 dias há muitos stops juntos. Se o preço vai lá, dispara as vendas e fecha de volta acima do fundo, perto da máxima do dia, quem precisava vender já vendeu.',
    origin: 'Criada para o Prophet. Parente conhecido: o "spring" de Wyckoff.', adapted: null,
    def: {
      steps: [{ conds: [{ t: 'false_break', n: 20 }, { t: 'close_pos', min: 60 }, { t: 'above_ma', ma: 'sma', n: 200 }] }], window: 1,
      exit: { ...NONE, maxBars: 15, stop: { t: 'setup' }, target: { t: 'r', k: 2 } },
    },
  },
  {
    key: 'compressao', name: 'Compressão e estouro', group: 'autoral', family: 'Volatilidade',
    idea: 'A volatilidade anda em ciclos: depois de um período apertado vem um largo. A tendência diz para que lado é mais provável, e o volume mostra que alguém entrou.',
    origin: 'Criada para o Prophet. Parente conhecido: o "squeeze" das Bandas de Bollinger.', adapted: null,
    def: {
      steps: [{ conds: [{ t: 'atr_ratio', n: 7, slow: 50, max: 0.75 }, { t: 'above_ma', ma: 'sma', n: 50 }] }, { conds: [{ t: 'break_high', n: 10 }, { t: 'volume_above', n: 20, mult: 1.5 }] }], window: 5,
      exit: { ...NONE, maxBars: 30, stop: { t: 'low', n: 10 }, target: { t: 'r', k: 3 } },
    },
  },
  {
    key: 'choque-noticia', name: 'Choque de notícia', group: 'autoral', family: 'Notícia',
    idea: 'Uma notícia boa e inesperada não entra toda no preço no primeiro dia: fundos grandes levam semanas para montar posição. Alta forte, volume muito acima do normal e fechamento perto da máxima são o rastro disso.',
    origin: 'Criada para o Prophet. Parente conhecido: a deriva de preço depois de resultados, estudada desde os anos 1960.', adapted: null,
    def: {
      steps: [{ conds: [{ t: 'change', op: 'min', pct: 4 }, { t: 'volume_above', n: 20, mult: 3 }, { t: 'close_pos', min: 70 }] }], window: 1,
      exit: { ...NONE, maxBars: 40, stop: { t: 'setup' } },
    },
  },
  {
    key: 'recuo-sem-vendedores', name: 'Recuo sem vendedores', group: 'autoral', family: 'Retração',
    idea: 'Recuo com volume secando é falta de comprador por uns dias, não chegada de vendedor. Quando o volume volta junto com a alta, a tendência retoma.',
    origin: 'Criada para o Prophet. Parente conhecido: o teste sem oferta de Wyckoff.', adapted: null,
    def: {
      steps: [
        { conds: [{ t: 'lower_closes', n: 3 }, { t: 'volume_dry', n: 3, base: 20, mult: 0.8 }, { t: 'above_ma', ma: 'sma', n: 50 }, { t: 'ma_rising', ma: 'sma', n: 50, k: 10 }] },
        { conds: [{ t: 'break_high', n: 1 }, { t: 'volume_above', n: 3, mult: 1 }] },
      ], window: 5,
      exit: { ...NONE, maxBars: 20, stop: { t: 'setup' }, target: { t: 'r', k: 2 } },
    },
  },
  {
    key: 'forca-dia-ruim', name: 'Força em dia ruim', group: 'autoral', family: 'Fluxo',
    idea: 'Ação que sobe com volume num dia em que o mercado cai mostra um comprador com pressa e ordem grande, que leva dias para terminar.',
    origin: 'Criada para o Prophet. Parente conhecido: a força relativa: comprar quem resiste quando o mercado cai.', adapted: null,
    def: {
      steps: [{ conds: [{ t: 'market_change', op: 'max', pct: -1 }, { t: 'change', op: 'min', pct: 1 }, { t: 'volume_above', n: 20, mult: 1.2 }, { t: 'above_ma', ma: 'sma', n: 50 }] }], window: 1,
      exit: { ...NONE, maxBars: 10, stop: { t: 'atr', n: 14, k: 2 } },
    },
  },
];

export const templateOf = (key: string | null | undefined): Template | null => CATALOG.find((t) => t.key === key) ?? null;
