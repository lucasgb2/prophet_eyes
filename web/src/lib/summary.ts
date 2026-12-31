/** Resumo diário pelo Telegram: o que olhar antes da abertura. Funções puras. */
import { INDICATORS, type IndicatorId } from './indicators';
import { isTradingDay } from './market';
import { fmtPrice } from './markets';
import { hitOf, NEAR_PCT, resultAt, summarize, toStopPct, type Position } from './portfolio';

const FROM_MIN = 8 * 60 + 30, TO_MIN = 12 * 60; // sai às 08:30 de Brasília; se o servidor estiver parado, até o meio-dia
const MAX_LINES = 15;

/** Dia de Brasília (AAAA-MM-DD). */
export const brDate = (nowS: number) => new Date((nowS - 3 * 3600) * 1000).toISOString().slice(0, 10);

export function summaryDue(nowS: number): boolean {
  const d = new Date((nowS - 3 * 3600) * 1000), min = d.getUTCHours() * 60 + d.getUTCMinutes();
  return isTradingDay(nowS) && min >= FROM_MIN && min < TO_MIN;
}

export type SummaryData = {
  now: number;
  positions: Position[];
  /** Varredura da B3: só os papéis do usuário (abas e carteira). */
  scanDay: number | null;
  /** true = a varredura não chegou ao último pregão. */
  scanLate: boolean;
  signals: { symbol: string; changePct: number | null; signals: { id: IndicatorId; side: 1 | -1 }[] }[];
  watched: number;
  /** `label`: o indicador ou a estratégia que ele segue. */
  robots: { symbol: string; timeframe: string; label: string; resultPct: number; trades: number; open: boolean }[];
  /** Tarefas paradas (rótulos). */
  problems: string[];
};

const num = (n: number, d = 2) => n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (n: number, d = 1) => `${n > 0 ? '+' : ''}${num(n, d)}%`;
const money = (currency: string, n: number) => `${n < 0 ? '-' : n > 0 ? '+' : ''}${currency === 'R$' ? `R$ ${num(Math.abs(n))}` : `${num(Math.abs(n))} ${currency}`}`;
const day = (s: number) => new Date(s * 1000).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit' });
const cut = (lines: string[]) => (lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `… e mais ${lines.length - MAX_LINES}`] : lines);

function positionLine(p: Position): string {
  if (p.price == null) return `• ${p.symbol}: sem cotação agora`;
  const result = pct((resultAt(p, p.price) / (p.qty * p.entryPrice)) * 100);
  const hit = hitOf(p), room = toStopPct(p);
  const stop = hit === 'loss' ? '🛑 abaixo do stop' : hit === 'gain' ? '🎯 no stop gain'
    : room == null ? '⚠️ sem stop' : `${room <= NEAR_PCT ? '⚠️ ' : ''}stop a ${num(room, 1)}%`;
  return `• ${p.symbol} ${fmtPrice(p.market, p.symbol, p.price)} (${result}) · ${stop}`;
}

export function summaryText(d: SummaryData): string {
  const out = [`📋 Prophet · ${day(d.now)}`, '', 'CARTEIRA'];
  if (!d.positions.length) out.push('Nenhuma posição aberta registrada.');
  else {
    // pior primeiro: abaixo do stop, depois o mais perto dele; sem stop antes dos folgados
    const rank = (p: Position) => (hitOf(p) === 'loss' ? -1e9 : toStopPct(p) ?? NEAR_PCT);
    out.push(...cut([...d.positions].sort((a, b) => rank(a) - rank(b)).map(positionLine)));
    for (const t of summarize(d.positions)) {
      out.push(`Total em ${t.currency}: resultado ${money(t.currency, t.open)} · se os stops baterem ${money(t.currency, t.atStops)}${t.noStop ? ` (fora ${t.noStop} sem stop)` : ''}`);
    }
  }

  out.push('', `SINAIS NOS SEUS PAPÉIS${d.scanDay ? ` (pregão de ${day(d.scanDay)})` : ''}`);
  if (d.scanDay == null) out.push('A varredura ainda não tem dados.');
  else {
    if (d.scanLate) out.push('⚠️ A varredura está atrasada: falta o último pregão.');
    if (!d.watched) out.push('Nenhum papel da B3 nas suas abas ou carteira.');
    else if (!d.signals.length) out.push(`Nenhum sinal nos ${d.watched} papéis acompanhados.`);
    else out.push(...cut(d.signals.map((s) => {
      const names = (side: 1 | -1) => s.signals.filter((x) => x.side === side).map((x) => INDICATORS[x.id].label).join(', ');
      const parts = [names(1) && `compra: ${names(1)}`, names(-1) && `venda: ${names(-1)}`].filter(Boolean);
      return `• ${s.symbol}${s.changePct == null ? '' : ` (${pct(s.changePct)})`} · ${parts.join(' · ')}`;
    })));
  }

  if (d.robots.length) {
    out.push('', 'ROBÔS DE TESTE');
    out.push(...cut(d.robots.map((r) => `• ${r.symbol} ${r.timeframe} ${r.label}: ${pct(r.resultPct)} em ${r.trades} ${r.trades === 1 ? 'operação' : 'operações'}${r.open ? ' · comprado' : ''}`)));
  }

  out.push('', d.problems.length ? `⚠️ Parado: ${d.problems.join(', ')}` : '✅ Tarefas do app funcionando.');
  out.push('Sinal não é recomendação. Nenhuma ordem foi enviada.');
  return out.join('\n').slice(0, 4000); // limite de uma mensagem do Telegram: 4096
}
