/** null = não configurado. Um valor que não tem cara de token (ex.: um comentário do .env) conta como não configurado. */
export const botToken = () => (/^\d+:[\w-]+$/.test(process.env.TELEGRAM_BOT_TOKEN ?? '') ? process.env.TELEGRAM_BOT_TOKEN! : null);

/** Nome de usuário do bot (@...), para a tela dizer qual abrir. null = sem token ou Telegram fora. */
export async function botName(): Promise<string | null> {
  const token = botToken();
  if (!token) return null;
  return fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(5_000), cache: 'no-store' })
    .then((r) => r.json()).then((d) => d.result?.username ?? null).catch(() => null);
}

export async function telegram(chatId: string, text: string): Promise<boolean> {
  const token = botToken();
  if (!token) { console.warn('TELEGRAM_BOT_TOKEN ausente ou inválido no .env; alerta não enviado'); return false; }
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) console.error('Telegram falhou', r.status);
  return r.ok;
}
