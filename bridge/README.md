# Ponte do Profit (RTD) → Prophet

Lê as cotações em tempo real do Profit (Toro Trader, rodando no Wine) pelo RTD e as envia ao Prophet.
**Só lê. Não envia ordens e não escreve nada no Profit.**

Papéis: os de `symbols` no `bridge.json` (hoje PETR4 e VALE3; veja "Mudar os papéis"). O Profit precisa estar **aberto e logado**; se
estiver fechado, a ponte espera e não o abre.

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
Edite `symbols` em `~/.wine-torotrader/drive_c/pyrtd/bridge.json` e salve (até 50 papéis, códigos da B3 como `PETR4`).
Em até 5 s a ponte relê o arquivo, passa a acompanhar os papéis novos e larga os que saíram, sem desconectar do Profit.
Se o arquivo ficar inválido (JSON quebrado, código ruim), ela avisa no log e segue com a configuração anterior.
A mudança de `url` ou `token` também é lida na hora.

**"Ativo Inválido":** quando o Profit responde isso a um papel, o log avisa
(`BOVA11: o Profit respondeu 'Ativo Inválido' ...`). Pode ser código errado, ou um papel que o Profit não tem
carregado/liberado: o RTD não entregou BOVA11, ITUB4, BBDC4, ABEV3 nem WEGE3 em 29/12, mas entregou PETR3 e PETR4F
(a causa ainda não foi confirmada). A ponte pede o papel de novo a cada 60 s e avisa quando ele passar a responder
(reconectar com um papel válido foi testado; o caso de um papel que passa de inválido a válido ainda não).

## O que ela faz no Prophet
- O preço atual da B3 vem do Profit enquanto a ponte envia; se parar, volta sozinho para o yfinance.
- Monta candles de 1 minuto (`rtd_minute`) com as cotações recebidas. Não alimentam o gráfico: aparecem no modo "Só Profit" e nos estudos (aba Estudos, fonte "Gravados do Profit"). Todo dia depois das 18:50 o Prophet confere o que foi gravado contra o dia do Profit, o yfinance e a brapi (aba Estudos, "Dados do Profit"); se algo der "ruim", avisa no Telegram.

## Desfazer
`systemctl --user disable --now prophet-bridge`, apague `~/.wine-torotrader/drive_c/pyrtd` e as chaves de
`C:\pyrtd\DESFAZER_registro.txt` (antes de apagar a pasta). Nada disso mexe nos arquivos do Profit.
