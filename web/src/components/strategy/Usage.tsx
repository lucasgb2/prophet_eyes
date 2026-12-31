'use client';
import { useCallback, useEffect, useState } from 'react';
import Modal from '../Modal';
import SymbolInput from '../SymbolInput';
import RobotChart from '../tools/RobotChart';
import { useBinanceEnv } from '../useBinanceEnv';
import { baseLabel, call, mainTest, type Blocked, type Data } from './api';
import { count, dmy, num, share, Val, VerdictBadge } from './format';
import { MARKET_IDS, MARKETS, splitPair, type MarketId } from '@/lib/markets';
import { parseNum } from '@/lib/risk';
import { equity, MAX_ROBOTS, type Robot } from '@/lib/robot';
import { sameRules, unfit } from '@/lib/strategy';
import { MIN_TRADES } from '@/lib/strategy-test';
import { howLong } from '@/lib/strategy-text';
import type { AlertRow, StrategyRow } from '@/lib/strategy-store';
import { TIMEFRAMES, type Timeframe } from '@/lib/types';

const ENOUGH = MIN_TRADES.symbol; // operações dos robôs a partir das quais a comparação começa a dizer algo

/** Pôr a estratégia para trabalhar: robôs que operam de mentira e avisos no Telegram. Nada envia ordens. */
export default function Usage({ s, data, blocked, reload, say }: { s: StrategyRow; data: Data; blocked: Blocked; reload: () => Promise<void>; say: (text: string, error?: boolean) => void }) {
  const [robots, setRobots] = useState<Robot[] | null>(null);
  const [market, setMarket] = useState<MarketId>('b3');
  const [symbols, setSymbols] = useState<string[]>([]);
  const [chosen, setChosen] = useState<Timeframe>('1d');
  const [capital, setCapital] = useState('10000');
  const [busy, setBusy] = useState('');
  const [charted, setCharted] = useState<Robot | null>(null);
  const [binEnv] = useBinanceEnv();
  const env = market === 'binance' ? binEnv : 'production';

  const load = useCallback(async () => { const r = await call('/api/robots'); if (r.ok) setRobots(r.body); }, []);
  useEffect(() => { load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  const allowed = TIMEFRAMES.filter((t) => !unfit(s.def, market, t) && symbols.every((symbol) => !blocked(t, { market, symbol })));
  const timeframe = allowed.includes(chosen) ? chosen : allowed[0];
  const mine = (robots ?? []).filter((r) => r.strategyId === s.id), test = mainTest(s);
  const free = robots == null ? null : Math.max(0, MAX_ROBOTS - robots.length);
  const add = (list: string[]) => setSymbols((old) => [...new Set([...old, ...list])]);
  // a mesma escolha serve para os robôs e para os avisos: cada um liga só nos papéis em que ainda falta
  const running = new Set(mine.filter((r) => r.status === 'running' && r.market === market && r.timeframe === timeframe && sameRules(r.strategy, s.def)).map((r) => r.symbol));
  const warned = new Set(s.alerts.filter((a) => a.active && a.market === market && a.timeframe === timeframe).map((a) => a.symbol));
  const noRobot = symbols.filter((x) => !running.has(x)), noAlert = symbols.filter((x) => !warned.has(x));
  /** O que dizer quando o botão está parado por falta de papel. */
  const idle = (left: string[], what: string) => (!symbols.length ? 'Escolha acima em quais papéis.' : !left.length ? `${symbols.length === 1 ? `${symbols[0]} já tem` : 'Os papéis escolhidos já têm'} ${what} desta estratégia.` : null);

  /** Uma chamada por papel; os que falharem voltam com o motivo. */
  const each = async (what: string, list: string[], fn: (symbol: string) => Promise<string | null>) => {
    setBusy(what);
    const failed: string[] = [];
    for (const x of list) { const e = await fn(x); if (e) failed.push(`${x}: ${e}`); }
    await Promise.all([load(), reload()]);
    setBusy('');
    return { done: list.length - failed.length, failed };
  };
  const startRobots = async () => {
    const { done, failed } = await each('robots', noRobot, async (symbol) => { const r = await call('/api/robots', 'POST', { market, env, symbol, timeframe, strategyId: s.id, capital: parseNum(capital) }); return r.ok ? null : r.error; });
    say([done ? `${count(done, 'robô ligado', 'robôs ligados')}. Só valem sinais de candles que fecharem a partir de agora.` : '', ...failed].filter(Boolean).join(' '), !done);
  };
  const startAlerts = async () => {
    let force = false;
    const { done, failed } = await each('alerts', noAlert, async (symbol) => {
      const body = { strategyId: s.id, market, symbol, timeframe };
      let r = await call('/api/strategies/alerts', 'POST', { ...body, force });
      if (r.body?.needsConfirm) {
        if (!confirm(`${r.error}\n\nO aviso só informa: nenhuma ordem é enviada.`)) return 'não ligado';
        force = true;
        r = await call('/api/strategies/alerts', 'POST', { ...body, force });
      }
      return r.ok ? null : r.error;
    });
    say([done ? `${count(done, 'aviso ligado', 'avisos ligados')}.` : '', ...failed].filter(Boolean).join(' '), !done);
  };
  const toggle = async (a: AlertRow) => {
    let r = await call('/api/strategies/alerts', 'PATCH', { id: a.id, active: !a.active });
    if (r.body?.needsConfirm && confirm(`${r.error}\n\nO aviso só informa: nenhuma ordem é enviada.`)) r = await call('/api/strategies/alerts', 'PATCH', { id: a.id, active: true, force: true });
    if (!r.ok && !r.body?.needsConfirm) say(r.error, true);
    await reload();
  };
  const act = async (url: string, method: string, body?: unknown) => { const r = await call(url, method, body); if (!r.ok) say(r.error, true); await Promise.all([load(), reload()]); };

  // operações encerradas pelos robôs (as que o usuário cortou ao parar não são da regra)
  const trades = mine.flatMap((r) => r.state.trades).filter((t) => t.reason !== 'robô parado');
  const mean = trades.length ? trades.reduce((a, t) => a + t.pct, 0) / trades.length : null;
  const perYear = (test?.perPaperYear ?? 0) * mine.filter((r) => r.status === 'running').length;
  const over = free != null && noRobot.length > free, robotIdle = idle(noRobot, 'robô'), alertIdle = idle(noAlert, 'aviso');

  return (
    <div className="st-page">
      <section>
        <h4>Usar em</h4>
        <div className="st-bar">
          <select aria-label="Mercado" value={market} onChange={(e) => { setMarket(e.target.value as MarketId); setSymbols([]); }}>{MARKET_IDS.map((m) => <option key={m} value={m}>{MARKETS[m].label}</option>)}</select>
          {allowed.length ? <select aria-label="Timeframe" value={timeframe} onChange={(e) => setChosen(e.target.value as Timeframe)}>{TIMEFRAMES.map((t) => <option key={t} disabled={!allowed.includes(t)}>{t}</option>)}</select> : <span className="warn">{unfit(s.def, market, '1d')}</span>}
          <SymbolInput key={symbols.length} symbol="" market={market} env={env} onSelect={(x) => add([x])} />
          {market === 'b3' && [5, 10].map((n) => <button key={n} disabled={!data.liquid.length} title="As ações de maior volume financeiro no último mês" onClick={() => add(data.liquid.slice(0, n))}>+ {n} mais negociadas</button>)}
        </div>
        {symbols.length > 0 && <div className="st-chips">{symbols.map((x) => <span key={x}>{x}<button aria-label={`Tirar ${x}`} onClick={() => setSymbols(symbols.filter((y) => y !== x))}>×</button></span>)}<button className="link" onClick={() => setSymbols([])}>limpar</button></div>}

        <div className="st-cols even">
          <div className="st-card">
            <h4>🤖 Robô de teste</h4>
            <p className="muted">Compra e vende de mentira com candles que ainda vão acontecer, com as mesmas regras do teste no histórico. Um robô por papel, cada um com o seu saldo.</p>
            <div className="st-bar">
              <label className="muted">Valor simulado em cada <input inputMode="decimal" size={9} value={capital} onChange={(e) => setCapital(e.target.value)} /> {market === 'b3' ? 'R$' : symbols[0] ? splitPair(symbols[0]).quote : ''}</label>
              <button className="on" disabled={!!busy || !noRobot.length || !timeframe || over || !(parseNum(capital) > 0)} onClick={startRobots}>{busy === 'robots' ? 'Ligando…' : noRobot.length > 1 ? `Ligar ${noRobot.length} robôs` : 'Ligar robô'}</button>
            </div>
            {free != null && <p className={over ? 'warn' : 'muted'}>{over ? `Faltam vagas: são ${noRobot.length} robôs novos e ${free === 1 ? 'há 1 vaga' : `há ${free} vagas`}. Tire alguns papéis ou exclua robôs parados.` : `${robotIdle ? `${robotIdle} ` : ''}Há ${count(free, 'vaga', 'vagas')} de ${MAX_ROBOTS}.`}</p>}
          </div>
          <div className="st-card">
            <h4>🔔 Aviso no Telegram</h4>
            <p className="muted">Uma mensagem quando a estratégia der sinal no candle que fechou, com o stop e o alvo calculados.{market === 'b3' && timeframe === '1d' && ' No diário das ações, chega à noite, depois que a B3 publica o pregão (entre 20h30 e 21h30), a tempo da abertura seguinte.'} Só liga depois de testada com as regras de agora.</p>
            <div className="st-bar">
              {test ? <VerdictBadge v={test.verdict} /> : <span className="muted">Ainda sem teste.</span>}
              <button disabled={!!busy || !noAlert.length || !timeframe || !test} onClick={startAlerts}>{busy === 'alerts' ? 'Ligando…' : noAlert.length > 1 ? `Ligar ${noAlert.length} avisos` : 'Ligar aviso'}</button>
            </div>
            {alertIdle && <p className="muted">{alertIdle}</p>}
            {!data.telegram && <p className="warn">Cadastre o seu chat no painel Notificações (barra da direita) para receber.</p>}
          </div>
        </div>
      </section>

      <section>
        <h4>Robôs desta estratégia</h4>
        {robots == null ? <p className="muted">Carregando…</p> : !mine.length ? <p className="muted">Nenhum robô ainda. {test?.perPaperYear ? `No teste, cada papel deu ${num(test.perPaperYear, 1)} operações por ano: com 10 papéis, juntar ${ENOUGH} operações levaria uns ${howLong(ENOUGH / (test.perPaperYear * 10))}.` : ''}</p> : (
          <>
            <table className="st-compare">
              <thead><tr><th /><th className="n">Operações</th><th className="n">Acerto</th><th className="n">Média por operação</th></tr></thead>
              <tbody>
                <tr><th>Robôs, desde {dmy(Math.min(...mine.map((r) => r.createdAt)))}</th><td className="n">{trades.length}</td><td className="n">{trades.length ? share(trades.filter((t) => t.pct > 0).length / trades.length) : '—'}</td><td className="n"><Val n={mean} /></td></tr>
                {test && <tr><th>Teste no histórico ({baseLabel(test)})</th><td className="n">{test.n.toLocaleString('pt-BR')}</td><td className="n">{share(test.winRate)}</td><td className="n"><Val n={test.meanPct} /></td></tr>}
              </tbody></table>
            <p className="muted">{trades.length >= ENOUGH ? 'Já dá para comparar com o teste: se a média dos robôs ficar bem abaixo, o que funcionava no passado não se repetiu.'
              : `Com menos de ${ENOUGH} operações, a diferença ainda é sorte ou azar.${perYear > 0 ? ` No ritmo do teste, faltam uns ${howLong((ENOUGH - trades.length) / perYear)}.` : ''}`}</p>
            <div className="scrollx"><table>
              <thead><tr><th>Papel</th><th>Situação</th><th className="n">Ganho ou perda</th><th className="n">Operações</th><th>Desde</th><th /></tr></thead>
              <tbody>{mine.map((r) => (
                <tr key={r.id}><td>{r.symbol} · {r.timeframe}{r.env === 'testnet' && <span className="jtag">Homologação</span>}{!sameRules(r.strategy, s.def) && <span className="jtag" title="A estratégia mudou depois que ele foi ligado: ele segue com as regras antigas">regras antigas</span>}</td>
                  <td>{r.status === 'stopped' ? 'Parado' : r.state.position ? 'Comprado' : r.state.pending === 'buy' ? 'Compra na próxima abertura' : 'Esperando sinal'}</td>
                  <td className="n"><Val n={(equity(r.state) / r.capital - 1) * 100} /></td><td className="n">{r.state.trades.length}</td><td>{dmy(r.createdAt)}</td>
                  <td><button onClick={() => setCharted(r)}>Gráfico</button>{' '}
                    {r.status === 'running' ? <button onClick={() => { if (confirm(`Parar o robô de ${r.symbol}? A posição simulada é encerrada e ele não volta a rodar.`)) act('/api/robots', 'PATCH', { id: r.id }); }}>Parar</button>
                      : <button onClick={() => { if (confirm(`Excluir o robô de ${r.symbol} e o histórico dele?`)) act(`/api/robots?id=${r.id}`, 'DELETE'); }}>Excluir</button>}</td></tr>))}
              </tbody></table></div>
          </>)}
      </section>

      <section>
        <h4>Avisos no Telegram</h4>
        {!s.alerts.length ? <p className="muted">Nenhum aviso.</p> : (
          <table>
            <thead><tr><th>Papel</th><th>Situação</th><th /></tr></thead>
            <tbody>{s.alerts.map((a) => (
              <tr key={a.id}><td>{a.symbol} · {a.timeframe}</td><td>{a.active ? 'Ligado' : 'Desligado'}</td>
                <td><button onClick={() => toggle(a)}>{a.active ? 'Desligar' : 'Ligar'}</button>{' '}<button onClick={() => act(`/api/strategies/alerts?id=${a.id}`, 'DELETE')}>Excluir</button></td></tr>))}
            </tbody></table>)}
      </section>

      {charted && <Modal title={`${charted.symbol} · ${charted.timeframe} · ${charted.strategyName}`} wide onClose={() => setCharted(null)}><RobotChart id={charted.id} /></Modal>}
    </div>
  );
}
