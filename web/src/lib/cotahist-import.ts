/** Baixa e lê os arquivos da B3 (COTAHIST), anuais ou de um dia. Lê em fluxo: nada é gravado em disco. */
import { createInflateRaw } from 'node:zlib';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';

/** Primeiro ano do diário da B3 que o Prophet guarda; 0 desliga. Antes de 1995 os preços estão em outras moedas. */
export function historyFrom(): number {
  const n = Number(process.env.HISTORY_FROM || 2012);
  return n === 0 || (Number.isInteger(n) && n >= 1995 && n <= new Date().getUTCFullYear()) ? n : 2012;
}
const BASE = () => process.env.COTAHIST_URL ?? 'https://bvmf.bmfbovespa.com.br/InstDados/SerHist';

/** O zip tem um único arquivo: pula o cabeçalho local e descompacta o resto conforme chega. */
async function* zipBody(stream: AsyncIterable<Uint8Array>) {
  let head = Buffer.alloc(0), skipped = false;
  for await (const chunk of stream) {
    if (skipped) { yield chunk; continue; }
    head = Buffer.concat([head, chunk]);
    if (head.length < 30) continue;
    if (head.readUInt32LE(0) !== 0x04034b50 || head.readUInt16LE(8) !== 8) throw new Error('zip da B3 em formato inesperado');
    const start = 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    if (head.length < start) continue;
    skipped = true;
    yield head.subarray(start);
  }
}

/** Lê um arquivo da B3 linha a linha; se `onLine` devolver uma promessa, espera por ela. false = o arquivo não existe (404). */
export async function readB3Zip(file: string, onLine: (line: string) => void | Promise<void>): Promise<boolean> {
  const res = await fetch(`${BASE()}/${file}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10 * 60_000), cache: 'no-store' });
  if (res.status === 404) return false;
  if (!res.ok || !res.body) throw new Error(`B3 respondeu ${res.status} para ${file}`);
  const source = Readable.from(zipBody(res.body as unknown as AsyncIterable<Uint8Array>));
  const inflate = createInflateRaw();
  source.on('error', (e) => inflate.destroy(e));
  source.pipe(inflate);
  let lines = 0, trailer = false;
  for await (const line of createInterface({ input: inflate.setEncoding('latin1'), crlfDelay: Infinity })) {
    lines++;
    if (line.startsWith('99')) trailer = true;
    const wait = onLine(line);
    if (wait) await wait;
  }
  if (!trailer) throw new Error(`${file} veio incompleto (${lines} linhas)`);
  return true;
}
