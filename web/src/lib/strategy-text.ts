/** Uma estratégia e o resultado do teste dela em frases, para a tela e para o aviso. Funções puras. */
import { INDICATORS } from './indicators';
import type { Cond, MaKind, Op, Strategy } from './strategy';
import { HISTORY, MIN_TRADES, TEST_COST_PCT, UNIVERSE, type PaperData, type StrategyTest, type Verdict } from './strategy-test';
import type { Timeframe } from './types';

const num = (x: number) => String(x).replace('.', ',');
const maName = (k: MaKind, n: number) => (k === 'ema' ? `EMA ${n}` : `média simples ${n}`);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const candles = (n: number) => plural(n, 'candle', 'candles');
/** "do candle anterior", "dos 10 candles anteriores". */
const before = (n: number) => (n === 1 ? 'do candle anterior' : `dos ${n} candles anteriores`);

/** "alta de 4% ou mais", "queda de 1% ou mais"; quando o sinal e o sentido não combinam, a forma por extenso. */
const change = (op: Op, pct: number) =>
  op === 'min' && pct > 0 ? `alta de ${num(pct)}% ou mais` : op === 'max' && pct < 0 ? `queda de ${num(-pct)}% ou mais` : `variação de ${op === 'min' ? 'pelo menos' : 'no máximo'} ${num(pct)}%`;

/** `step`: número do passo (a condição pode citar o anterior). `selling`: a condição está na saída. */
export function describeCond(c: Cond, step: number, selling = false): string {
  switch (c.t) {
    case 'above_ma': return `fechamento acima da ${maName(c.ma, c.n)}`;
    case 'below_ma': return `fechamento abaixo da ${maName(c.ma, c.n)}`;
    case 'touch_ma': return c.tolPct ? `a faixa do candle tocou na ${maName(c.ma, c.n)} (±${num(c.tolPct)}%)` : `o candle tocou na ${maName(c.ma, c.n)}`;
    case 'ma_rising': return `${maName(c.ma, c.n)} subindo (acima do valor de ${candles(c.k)} antes)`;
    case 'ma_turn_up': return `${maName(c.ma, c.n)} virou para cima`;
    case 'ma_turn_down': return `${maName(c.ma, c.n)} virou para baixo`;
    case 'ma_cross_up': return `${maName(c.ma, c.n)} cruzou a ${maName(c.ma, c.slow)} para cima`;
    case 'ma_cross_down': return `${maName(c.ma, c.n)} cruzou a ${maName(c.ma, c.slow)} para baixo`;
    case 'rsi_turn_up': return `IFR ${c.n} virou para cima, com o ponto mais baixo entre ${num(c.from)} e ${num(c.to)}`;
    case 'rsi_range': return `IFR ${c.n} entre ${num(c.from)} e ${num(c.to)}`;
    case 'rsi_cross_up': return `IFR ${c.n} cruzou ${num(c.level)} para cima`;
    case 'volume_above': return `volume acima de ${num(c.mult)}× a média ${before(c.n)}`;
    case 'volume_dry': return `volume médio dos últimos ${candles(c.n)} abaixo de ${num(c.mult)}× a média dos ${c.base} anteriores`;
    case 'bullish': return 'candle de alta (fechou acima da abertura)';
    case 'change': return `candle com ${change(c.op, c.pct)}`;
    case 'market_change': return `BOVA11 com ${change(c.op, c.pct)} no dia`;
    case 'close_pos': return `fechamento nos ${num(Math.round((100 - c.min) * 100) / 100)}% de cima da faixa do candle`;
    case 'lower_closes': return plural(c.n, 'fechamento em queda', 'fechamentos seguidos em queda');
    case 'break_high': return `fechamento acima da máxima ${before(c.n)}`;
    case 'break_low': return `fechamento abaixo da mínima ${before(c.n)}`;
    case 'false_break': return `furou a mínima ${before(c.n)} e fechou de volta acima dela`;
    case 'break_ref_high': return `fechamento acima da máxima do candle do passo ${step - 1}`;
    case 'atr_ratio': return `volatilidade apertada: ATR ${c.n} de até ${num(c.max)}× o ATR ${c.slow}`;
    case 'indicator': return `sinal de ${selling ? 'venda' : 'compra'}: ${INDICATORS[c.id].label}`;
  }
}

/** Cada saída em uma frase curta. */
export function describeExit(s: Strategy): string[] {
  const { stopPct, targetPct, maxBars, stop, stopAt, target, when } = s.exit, out: string[] = [];
  if (stopPct != null) out.push(`stop loss de ${num(stopPct)}%`);
  if (stop) out.push(stop.t === 'setup' ? `stop loss na mínima ${s.steps.length > 1 ? 'da montagem (do passo 1 ao sinal)' : 'do candle do sinal'}` : stop.t === 'low' ? `stop loss na mínima ${stop.n === 1 ? 'do candle do sinal' : `dos últimos ${stop.n} candles`}` : `stop loss a ${num(stop.k)}× o ATR ${stop.n} abaixo da entrada`);
  if (stopAt) out[0] += ' (tocou nele, vende no fechamento do candle)';
  if (targetPct != null) out.push(`stop gain de ${num(targetPct)}%`);
  if (target) out.push(target.t === 'r' ? `stop gain a ${num(target.k)}× o risco` : `venda na máxima ${before(target.n)} (o alvo anda a cada candle)`);
  for (const c of when ?? []) out.push(`venda se ${describeCond(c, 0, true)}`);
  if (maxBars != null) out.push(`prazo de ${candles(maxBars)}`);
  return out;
}

/** A estratégia inteira em frases. */
export function describeStrategy(s: Strategy): string[] {
  const lines = s.steps.map((st, k) => `Passo ${k + 1}: ${st.conds.map((c) => describeCond(c, k + 1)).join(' e ')}.`);
  if (s.steps.length > 1) lines.push(`Os passos acontecem nessa ordem, em até ${candles(s.window)} do primeiro ao último.`);
  lines.push(`Sinal no fechamento do último passo; compra na abertura seguinte. Saída: ${describeExit(s).join(', ')}.`);
  return lines;
}

/** A regra em uma linha, para listas. */
export const summaryLine = (s: Strategy) => s.steps.map((st, k) => st.conds.map((c) => describeCond(c, k + 1)).join(' e ')).join(' → ');

const dec = (x: number) => (Number(x.toFixed(2)) || 0).toFixed(2).replace('.', ',');

/** "14 dias", "18 meses", "3 anos". */
export function howLong(years: number): string {
  const m = Math.round(years * 12), days = Math.max(1, Math.round(years * 365.25));
  return days < 45 ? plural(days, 'dia', 'dias') : m < 24 ? plural(m, 'mês', 'meses') : `${Math.round(years).toLocaleString('pt-BR')} anos`;
}
const YEAR_S = 365.25 * 86400;

// ---------------------------------------------------------------------------------------------------- as duas perguntas

/** Os critérios que decidem o veredito. Testes de antes de 30/12/2026 guardam também o do BOVA11, que virou só informação. */
export const judged = (r: Pick<StrategyTest, 'criteria'>) => r.criteria.filter((c) => c.id !== 'bova');

export type Answer = { head: string; text: string };
const STAKE = 10_000;
const money = (x: number, market: string | null) => `${market === 'binance' ? '' : 'R$ '}${Math.round(x).toLocaleString('pt-BR')}`;

/** O número que responde "deu lucro?": o resultado do período inteiro em um papel; nas ações da B3, a média de cada operação. */
export const profitOf = (t: { mode: string; totalReturnPct: number | null; meanPct: number | null }) => (t.mode === 'symbol' ? t.totalReturnPct ?? t.meanPct : t.meanPct);

/** O CDI rende tudo o que rende; do lado das ações, falta o dividendo. */
const NO_DIVIDENDS = ' (os dividendos das ações não entram na conta).';
/** Deu lucro? O resultado, já com o custo, e o que o CDI daria nos mesmos dias: ganhar menos que ele é perder para o dinheiro parado. */
export function profitAnswer(r: StrategyTest): Answer {
  const x = profitOf(r);
  if (!r.n || x == null) return { head: 'Sem operações', text: 'A regra não deu nenhum sinal no período.' };
  const head = x > 0 ? 'Sim' : 'Não', open = r.mode === 'symbol' && r.openAtEnd ? ' A última ainda estava aberta e conta pelo último fechamento.' : '';
  if (r.mode === 'symbol' && r.totalReturnPct != null) return { head, text: `${money(STAKE, r.market)} viraram ${money(STAKE * (1 + x / 100), r.market)} em ${plural(r.n, 'operação', 'operações')}, já com o custo e reinvestindo tudo.${open}${
    r.cdi?.totalPct != null ? ` No CDI, só nos dias em que a regra esteve comprada, virariam ${money(STAKE * (1 + r.cdi.totalPct / 100), r.market)}${NO_DIVIDENDS}` : ''}` };
  return { head, text: `Com ${money(STAKE, r.market)} em cada operação, ${x > 0 ? 'o lucro' : 'a perda'} médi${x > 0 ? 'o' : 'a'} foi de ${money(Math.abs(STAKE * x) / 100, r.market)} por operação, já com o custo.${
    r.cdi ? ` O CDI daria ${money((STAKE * r.cdi.meanPct) / 100, r.market)} nos mesmos dias${NO_DIVIDENDS}` : ''}` };
}

/** A resposta curta de "a regra ajudou?". `verdict` vem dos critérios; na reprovada, a vantagem diz se ela atrapalhou ou só não provou. */
export const helpHead = (t: { verdict: Verdict; edgePct: number | null }) =>
  t.verdict === 'aprovada' ? 'Sim' : t.verdict === 'inconclusiva' ? 'Não dá para saber' : (t.edgePct ?? 0) > 0 ? 'Não provou' : 'Não';

/** A regra ajudou, ou o papel daria o mesmo sem ela? A primeira coisa que pesou, sem jargão. */
export function helpAnswer(r: StrategyTest): Answer {
  const edge = r.ruler.edgePct ?? 0, all = judged(r), failed = all.filter((c) => !c.ok), bad = (id: string) => failed.some((c) => c.id === id);
  // testes da versão 1 usavam outra régua: a frase não pode citar a de agora
  const ruler = r.v == null ? 'a régua antiga' : r.mode === 'universe' ? 'comprar todas as ações líquidas nas mesmas datas' : `comprar ${r.symbol} em qualquer dia, pelo mesmo tempo`;
  const head = helpHead({ verdict: r.verdict, edgePct: edge });
  if (!r.n) return { head, text: 'Sem operações, não há o que comparar.' };
  if (r.verdict === 'inconclusiva') {
    // nas ações da B3, o primeiro ano só serve para um papel entrar na lista
    const years = r.from != null && r.to != null ? (r.to - r.from) / YEAR_S - (r.mode === 'universe' ? 1 : 0) : 0;
    const why = r.n >= r.minTrades ? `O histórico cobre só ${howLong(years)}, uma fase só do mercado, e é preciso ter pelo menos um ano para julgar.`
      : `${r.n === 1 ? 'Foi' : 'Foram'} só ${plural(r.n, 'operação', 'operações')}, e é preciso ter ${r.minTrades} para julgar.${years > 0 ? ` Nesse ritmo, seriam precisos uns ${howLong((years * r.minTrades) / r.n)} de histórico.` : ''}`;
    return { head, text: `${why} Os números ainda podem ser sorte ou azar.` };
  }
  if (r.verdict === 'aprovada') return { head, text: `Cada operação rendeu em média ${dec(edge)} p.p. a mais que ${ruler}, e passou em todos os critérios. É o passado, que não garante o que vem.` };
  const more = `Cada operação rendeu em média ${dec(edge)} p.p. a mais que ${ruler}`;
  const why = edge <= 0 ? `Cada operação rendeu em média ${dec(-edge)} p.p. a menos que ${ruler}.`
    : bad('regua') ? `${more}: é pouco, o mínimo para compensar é 0,30.`
      : bad('media') ? `${more}, mas mesmo assim perdeu dinheiro.`
        : bad('intervalo') ? `${more}, mas isso ainda cabe no acaso (o intervalo de 95% vai ${failed.find((c) => c.id === 'intervalo')!.detail}).`
          : bad('placebo') ? `${more}, mas preços embaralhados, sem nada a explorar, dão resultado parecido.`
            : `${more}, mas o ganho veio de uma parte do período e não se repete no resto.`;
  return { head, text: `${why} Falhou em ${failed.length} de ${all.length} critérios.` };
}

// ---------------------------------------------------------------------------------------------------- em que dados

const CHART: Record<Timeframe, string> = { '1m': 'de 1 minuto', '5m': 'de 5 minutos', '15m': 'de 15 minutos', '30m': 'de 30 minutos', '60m': 'de 60 minutos', '1d': 'diário', '1wk': 'semanal', '1mo': 'mensal' };
/** "gráfico diário (1d)". */
export const chartName = (tf: Timeframe) => `gráfico ${CHART[tf]} (${tf})`;
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const date = (t: number) => new Date((t - 3 * 3600) * 1000);
const day = (t: number) => date(t).toISOString().slice(0, 10).split('-').reverse().join('/');
const monthYear = (t: number) => `${MONTHS[date(t).getUTCMonth()]}/${date(t).getUTCFullYear()}`;

/** Em que dados os números se apoiam. `warn`: dá para testar, mas o resultado diz pouco; `bad`: não há o que testar. */
export type Basis = { tone: 'ok' | 'warn' | 'bad'; title: string; lines: string[]; /** O que as fontes responderam, sem tradução: fica recolhido na tela. */ detail?: string };

type Span = { from: number; to: number };
/** O teste é de quando o histórico guardado começava bem mais tarde: vale testar de novo, com mais história. */
export const usedLess = (t: { from: number | null }, from: number | null | undefined) => t.from != null && from != null && t.from - from > 45 * 86400;

/** As ações da B3, pelos testes que estão na tela. `span`: o período do diário guardado agora. */
export function universeBasis(tests: { papers: number; from: number | null; to: number | null; firstAt: number | null }[], span: Span | null = null): Basis {
  const ends = tests.flatMap((t) => t.to ?? []), firsts = tests.flatMap((t) => t.firstAt ?? []), old = tests.filter((t) => usedLess(t, span?.from));
  const lines = [`Cada linha é uma estratégia e soma as operações de todos os papéis${tests.length ? `: ${Math.max(...tests.map((t) => t.papers))} passaram por essa lista no período` : ''}.`];
  if (ends.length && firsts.length) lines.push(`Operações de ${monthYear(Math.min(...firsts))} a ${monthYear(Math.max(...ends))}, já com ${num(TEST_COST_PCT)}% de custo em cada uma.`);
  else if (span) lines.push(`O diário oficial da B3 guardado aqui vai de ${monthYear(span.from)} a ${monthYear(span.to)}.`);
  if (old.length) lines.push(`${old.length === 1 ? 'Um teste é' : `${old.length} testes são`} de quando o histórico começava em ${monthYear(Math.min(...old.map((t) => t.from!)))}. Agora ele começa em ${monthYear(span!.from)}: teste de novo para comparar no período inteiro.`);
  else if (ends.length && Math.max(...ends) - Math.min(...ends) > 30 * 86400) lines.push(`Há testes que param em ${day(Math.min(...ends))}: para a comparação ser justa, teste esses de novo.`);
  return { tone: 'ok', title: `Gráfico diário (1d), nas ${UNIVERSE.top} ações mais negociadas da B3 em cada dia`, lines };
}

/** Um papel, pelo histórico que há dele. `volume`: nomes das estratégias que olham volume. */
export function paperBasis(symbol: string, tf: Timeframe, d: PaperData & { error?: string | null }, volume: string[] = []): Basis {
  const on = `${symbol} no ${chartName(tf)}`;
  const codes = d.now ? [`${symbol} mudou de código: agora é ${d.now}.${tf === '1d' ? ' A série daqui já junta os dois.' : ''}`] : d.before?.length && tf === '1d' ? [`Inclui o tempo em que o código era ${d.before.join(' e ')}.`] : [];
  if (d.level === 'none' || d.from == null || d.to == null) return {
    tone: 'bad', title: `Sem dados para backtest: ${on}`,
    lines: [d.candles ? `São só ${candles(d.candles)}, e o teste precisa de pelo menos ${HISTORY.minCandles}.` : 'Nenhuma fonte do Prophet trouxe candles deste papel neste timeframe. Confira o código: ele pode ter mudado, ou o papel saiu da bolsa.', ...codes],
    detail: d.error ?? undefined,
  };
  const span = `${d.candles.toLocaleString('pt-BR')} candles, de ${day(d.from)} a ${day(d.to)}`, min = `${MIN_TRADES.symbol} operações`;
  const [title, line] = {
    short: [`Pouco histórico para backtest: ${on}`, `${span}: só ${howLong((d.to - d.from) / YEAR_S)}, uma fase só do mercado. Dá para rodar, mas com menos de um ano de histórico o resultado é sempre inconclusivo.`],
    few: [`Pouco histórico para backtest: ${on}`, `${span}. Com menos de ${HISTORY.fewCandles} candles, quase nenhuma estratégia junta as ${min} que o teste exige.`],
    ended: [`Dados antigos: ${on}`, `${span}. Os candles param aí: o papel saiu da bolsa ou quase não negocia.`],
    ok: [`Só ${on}`, `${span}. Se a estratégia der menos de ${min} aqui, o resultado é inconclusivo.`],
  }[d.level];
  const lines = [line, ...codes];
  if (d.noVolume >= 0.02 && volume.length) lines.push(`${Math.round(d.noVolume * 100)}% dos candles desta fonte vieram sem volume. Não confie aqui nas estratégias que olham volume: ${volume.join(', ')}.`);
  return { tone: d.level === 'ok' ? 'ok' : 'warn', title, lines };
}
