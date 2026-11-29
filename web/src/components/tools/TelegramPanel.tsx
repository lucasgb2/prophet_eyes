'use client';
import { useCallback, useEffect, useState } from 'react';
import type { ToolCtx } from './registry';

type Alert = { id: number; market?: string; symbol: string; timeframe: string; kind: string; value: number };
const j = (url: string, method = 'GET', body?: unknown) =>
  fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

export default function TelegramPanel({ ctx }: { ctx: ToolCtx }) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [chatId, setChatId] = useState('');
  const [saved, setSaved] = useState(false);
  const [daily, setDaily] = useState(true);
  const [bot, setBot] = useState<string | null>(null);
  const [configured, setConfigured] = useState(true);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [newAlert, setNewAlert] = useState({ kind: 'price_above', value: '' });

  const load = useCallback(() => j('/api/alerts').then((r) => r.json()).then((d) => { setAlerts(d.alerts); setChatId(d.telegramChatId ?? ''); }), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { j('/api/telegram').then((r) => r.json()).then((d) => { setDaily(d.daily); setBot(d.bot); setConfigured(d.configured); }); }, []);

  const send = async (what: 'test' | 'summary') => {
    setSending(true); setNote('Enviando…');
    const r = await j('/api/telegram', 'POST', { what }).catch(() => null);
    setNote(r?.ok ? 'Enviado: confira o Telegram.' : (await r?.json().catch(() => null))?.error ?? 'Não foi enviado.');
    setSending(false);
  };

  return (
    <div className="stack">
      <section>
        <h4>Conexão</h4>
        {!configured && <p role="alert">⚠️ O servidor ainda não tem o token do bot, então nada é enviado. Crie um bot no @BotFather, ponha o token em TELEGRAM_BOT_TOKEN no arquivo .env e recrie os serviços (docker compose up -d).</p>}
        <p className="muted">1) No Telegram, abra {bot ? <a href={`https://t.me/${bot}`} target="_blank" rel="noreferrer">@{bot}</a> : 'o bot do Prophet'} e envie /start. 2) Descubra seu chat_id com o @userinfobot, cole abaixo e salve. 3) Envie um teste.</p>
        <div className="row">
          <input placeholder="seu chat_id" value={chatId} onChange={(e) => { setChatId(e.target.value); setSaved(false); }} className="grow" />
          <button onClick={async () => { await j('/api/alerts', 'PUT', { telegramChatId: chatId }); setSaved(true); }}>Salvar</button>
        </div>
        {saved && <span className="muted">Salvo.</span>}
        <button disabled={sending} onClick={() => send('test')}>Enviar teste</button>
      </section>
      <section>
        <h4>Resumo diário</h4>
        <p className="muted">Às 8h30 dos dias de pregão: carteira e stops, sinais nos seus papéis, robôs e se algo parou.</p>
        <label className="row">
          <input type="checkbox" checked={daily} onChange={(e) => { setDaily(e.target.checked); j('/api/telegram', 'PUT', { daily: e.target.checked }); }} />
          Receber o resumo
        </label>
        <button disabled={sending} onClick={() => send('summary')}>Enviar o resumo agora</button>
        {note && <span className="muted">{note}</span>}
      </section>
      <section>
        <h4>Novo alerta para {ctx.symbol} ({ctx.timeframe})</h4>
        <div className="row">
          <select value={newAlert.kind} onChange={(e) => setNewAlert({ ...newAlert, kind: e.target.value })}>
            <option value="price_above">preço acima de</option><option value="price_below">preço abaixo de</option>
            <option value="rsi_above">RSI acima de</option><option value="rsi_below">RSI abaixo de</option>
          </select>
          <input type="number" step="any" placeholder="valor" value={newAlert.value} onChange={(e) => setNewAlert({ ...newAlert, value: e.target.value })} style={{ width: 90 }} />
        </div>
        <button disabled={!newAlert.value} onClick={async () => { await j('/api/alerts', 'POST', { ...newAlert, market: ctx.market, symbol: ctx.symbol, timeframe: ctx.timeframe }); setNewAlert({ ...newAlert, value: '' }); load(); }}>
          Criar alerta
        </button>
      </section>
      <section>
        <h4>Meus alertas</h4>
        {!alerts.length && <span className="muted">Nenhum alerta ainda.</span>}
        <table><tbody>{alerts.map((a) => (
          <tr key={a.id}><td>{a.symbol} {a.timeframe}{a.market && a.market !== 'b3' ? ` · ${a.market}` : ''}</td><td>{a.kind.replace('_', ' ')} {a.value}</td>
            <td><button onClick={async () => { await j(`/api/alerts?id=${a.id}`, 'DELETE'); load(); }}>×</button></td></tr>))}</tbody></table>
      </section>
    </div>
  );
}
