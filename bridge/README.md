# Ponte do Profit (RTD) → Prophet

Lê as cotações em tempo real do Profit (Toro Trader, rodando no Wine) pelo RTD e as envia ao Prophet.
**Só lê. Não envia ordens e não escreve nada no Profit.**

Papéis: os da **lista de RTD do próprio Profit** (janela de RTD/DDE dele). Pôs ou tirou um papel lá, a ponte acompanha
sozinha. O Profit precisa estar **aberto e logado**; se estiver fechado, a ponte espera e não o abre.

## Instalação (uma vez)
1. `./bridge/instalar.sh`: instala o Python do Windows em `~/.wine-torotrader/drive_c/pyrtd` (mesmo prefixo do
   Profit; o COM só enxerga o Profit ali) e registra as interfaces do RTD no Wine.
2. No `.env`: `BRIDGE_TOKEN=` com `openssl rand -hex 32`. Depois `docker compose up -d --build web`.
3. `~/.wine-torotrader/drive_c/pyrtd/bridge.json` (modelo em `bridge.example.json`), com o mesmo token. Dê `chmod 600`.
4. Teste sem enviar nada (lê 8 s e mostra o que veio), com o Profit aberto:
   `WINEPREFIX=~/.wine-torotrader /opt/wine-stable/bin/wine 'C:\pyrtd\python.exe' -u Z:\\home\\lucas\\workspace\\prophet_eyes\\bridge\\profit_rtd.py --check 8`
5. Ligar com o login: `mkdir -p ~/.config/systemd/user && cp bridge/prophet-bridge.service ~/.config/systemd/user/ && systemctl --user daemon-reload && systemctl --user enable --now prophet-bridge`

## Dia a dia
- Ver o que ela diz: `journalctl --user -u prophet-bridge -f`
- Parar / ligar: `systemctl --user stop prophet-bridge` / `start`
- Estado no Prophet (logado): `/api/bridge/status`
- Testes da lógica: `python3 bridge/test_profit_rtd.py`

## Mudar os papéis (sem reiniciar)
Inclua ou tire o papel na lista de RTD do Profit. A ponte lê essa lista no registro do Wine
(`HKCU\Software\Nelogica\ToroTrader\1.0\DDE`, só leitura) a cada 3 s; a mudança vale depois de duas leituras iguais, porque
o Profit apaga e regrava a lista ao salvar. Só entram papéis da B3 (`BBAS3_B_0`); futuros (`INDFUT_F_0`) ficam de fora.

No `bridge.json`, relido a cada 5 s:
- `symbols`: papéis a acompanhar sempre, mesmo fora da lista do Profit. Pode ficar vazia (`[]`).
- `auto`: `false` desliga a lista do Profit e deixa só os de `symbols`. Sem essa chave, vale `true`.

São até 50 papéis no total; o que passar disso fica de fora e o log avisa. Se o arquivo ficar inválido, a ponte avisa no log
e segue com a configuração anterior. Mudança de `url` ou `token` também é lida na hora.

**"Ativo Inválido":** pelo código curto (`BBAS3`), o RTD só reconhece papéis que o Profit já carregou desde que abriu. Por isso,
quando ele recusa, a ponte pede na hora pelo nome completo (`BBAS3_B_0`), e o próprio RTD carrega o papel (visto em 31/12 com
VALE3, BBAS3, EMBJ3 e NATU3). Se recusar dos dois jeitos, o log e o Prophet avisam e a ponte pede de novo a cada 60 s: confira
o código, ou abra o papel no Profit.

**Profit fechado:** a ponte espera fora do Wine (`profit_rtd.py --wait`, chamado pelo `run.sh`) e só entra nele quando o Profit
abre. Se o Profit cair com o Wine ligado, o Wine continua apontando para o processo morto (`RPC server unavailable`) até todos
os programas dele saírem: feche o Profit, espere uns 15 s e abra de novo.

**Login:** a ponte só fala com o RTD 20 s depois que a tela de login some. Antes disso cada chamada causa um erro interno no
Profit (`Access violation`), e em 31/12 ele caiu 1 s depois de um login em que a ponte tinha insistido por 2 minutos
(a causa da queda não foi provada, mas não vale arriscar).

## O que ela faz no Prophet
- Mostra quais papéis estão em sincronia: ponto ao lado do nome na aba (verde: sincronizando; amarelo: o Profit recusou; cinza: Profit fechado ou ponte parada) e a etiqueta "Profit" na busca de papéis.
- O preço atual da B3 vem do Profit enquanto a ponte envia; se parar, volta sozinho para o yfinance.
- Monta candles de 1 minuto (`rtd_minute`) com as cotações recebidas. Não alimentam o gráfico: aparecem no modo "Só Profit" e nos estudos (aba Estudos, fonte "Gravados do Profit"). Todo dia depois das 18:50 o Prophet confere o que foi gravado contra o dia do Profit, o yfinance e a brapi (aba Estudos, "Dados do Profit"); se algo der "ruim", avisa no Telegram.

## Desfazer
`systemctl --user disable --now prophet-bridge`, apague `~/.wine-torotrader/drive_c/pyrtd` e as chaves de
`C:\pyrtd\DESFAZER_registro.txt` (antes de apagar a pasta). Nada disso mexe nos arquivos do Profit.
