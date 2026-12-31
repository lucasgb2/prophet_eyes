# Estratégias: como o app monta, testa e só então avisa

Escrito em 29/12/2026, **antes** de existir código. Os critérios não mudam depois de ver um resultado. Mudar um número
exige uma linha datada em "Mudanças" no fim, com o motivo.

O app **nunca envia ordens**. Uma estratégia só gera aviso no Telegram.

## O que é uma estratégia
- **Passos em ordem.** Cada passo é um conjunto de condições (todas precisam valer no mesmo candle). O sinal sai no
  candle em que o último passo se cumpre, depois de os anteriores terem acontecido, nessa ordem, dentro da **janela**
  (candles contados do primeiro passo ao último). Um passo pode cair no mesmo candle do anterior; um passo com
  "rompe a máxima do candle do passo anterior" precisa de um candle depois.
- **Qual candle é o do passo anterior:** o mais recente em que aquele passo (e os anteriores a ele) se cumpriu antes do
  candle do sinal. Uma estratégia só dá novo sinal depois de o **primeiro** passo acontecer de novo: o mesmo recuo não
  gera dois sinais. Num estado que dura vários candles (por exemplo, fechar acima de uma média), só o primeiro candle da
  sequência dá sinal.
- **Só compra** (long). O sinal vale no fechamento do candle; a compra é na **abertura do candle seguinte**.
- **Saída:** stop loss %, stop gain % e/ou prazo em candles (pelo menos uma). Stop e alvo no mesmo candle: vale o stop.
  Abertura além do nível: vale a abertura. Posição aberta no fim dos dados: marcada no último fechamento.
- **Custo + deslizamento:** 0,2% por operação (ida e volta), fixo nos testes.
- Uma posição por papel por vez.

## Condições disponíveis (definições exatas)
`MM(n)` é a média móvel exponencial ou simples de n fechamentos, conforme escolhido.
1. **Fechamento acima / abaixo da média:** fechamento > MM(n) / fechamento < MM(n).
2. **Tocou na média (tolerância t%):** a faixa do candle (mínima a máxima) cruza a faixa MM(n) × (1 ± t%).
3. **IFR vira para cima (n, de a até b):** IFR[i] > IFR[i-1], IFR[i-1] ≤ IFR[i-2] (o ponto mais baixo foi o candle
   anterior) e a ≤ IFR[i-1] ≤ b. O candle i é o "candle de reversão".
4. **IFR entre a e b:** a ≤ IFR[i] ≤ b.
5. **IFR cruza o nível para cima:** IFR[i-1] < nível ≤ IFR[i].
6. **Volume acima da média (n, m×):** volume[i] > m × média do volume dos n candles anteriores (sem contar o atual).
7. **Candle de alta:** fechamento > abertura.
8. **Rompe a máxima dos n candles anteriores:** fechamento > maior máxima dos n candles anteriores.
9. **Rompe a máxima do candle do passo anterior:** fechamento > máxima do candle do passo anterior.
10. **Sinal de compra de um indicador do app** (EMA 9, médias, Bollinger, IFR, MACD, Donchian, VWAP, Estocástico, ADX,
    OBV): o indicador deu compra naquele candle, pelas mesmas regras do restante do app.

IFR é o RSI de Wilder. Todas as condições usam só candles já fechados até o candle avaliado (sem olhar o futuro).

## A regra do exemplo (modelo que vem pronto no app)
Escolhas minhas onde o texto era aberto, fixadas aqui antes de testar:
1. Passo 1, recuo em tendência de alta: tocou na EMA 21 (tolerância 0,5%) **e** fechamento acima da média simples 200.
2. Passo 2, virada: IFR 14 vira para cima com o ponto mais baixo entre 40 e 50.
3. Passo 3, rompimento: fechamento acima da máxima do candle de reversão **e** volume acima da média de 20 candles
   (1,0×) **e** fechamento acima da EMA 21 **e** da média simples 200.
4. Janela: 10 candles. Saída: stop 4%, alvo 8%, sem prazo.

## Como o teste é feito
Dois modos. O resultado sempre diz qual foi o modo, o período e quantas operações há.
- **Papel:** um papel e um timeframe, com todos os candles que o app tem (o histórico guardado).
- **Ações da B3, diário:** todas as ações e units do lote padrão do diário da B3 (tabela de varredura, de nov/2021 em
  diante, com ajuste de desdobramentos; desde 30/12/2026 ela começa em jan/2012: Mudanças, item 15). Um papel só entra num
  dia se tiver 252 pregões ou mais de histórico e estiver entre os **50 de maior volume financeiro médio de 20 dias daquele
  dia** (a lista é a do dia, não a de hoje, para não esconder os papéis que deixaram de existir). Sinal fora dos dias em que
  o papel era elegível não conta.

### Réguas e provas
- **Régua do papel:** para cada operação, a média do mesmo papel, no mesmo ano, entrando na abertura de cada candle
  (elegível, no modo universo) e saindo pelas mesmas regras de saída, com o mesmo custo. **Vantagem** = retorno da
  operação − essa média.
- **BOVA11 nas mesmas datas (só no diário):** o retorno do BOVA11 da abertura do dia da entrada até o fechamento do dia
  da saída (abertura, se a saída foi por prazo). **Vantagem sobre o BOVA11** = retorno da operação − esse retorno.
  Também é mostrado o comprar-e-segurar do BOVA11 e do papel no período inteiro.
- **Placebo:** a mesma estratégia em preços embaralhados. Cada candle vira um bloco (abertura / fechamento anterior,
  máxima e mínima e fechamento / abertura, volume); os blocos são sorteados em outra ordem e os preços reconstruídos.
  Isso mantém a distribuição dos retornos, o formato dos candles e o volume, e apaga a ordem no tempo (tendência,
  recuos, volume que acompanha o preço). 200 sorteios no modo papel; 30 sorteios de até 100 papéis no modo universo.
  Compara-se a **média líquida por operação** real com a de cada sorteio.
- **Intervalo de 95% da vantagem:** reamostrando meses de entrada com reposição (5.000 vezes).

## Veredito
Cada critério é calculado por código a partir do resultado; a tela mostra todos.

**Inconclusiva** (não dá para julgar): menos de **100 operações** no modo universo, ou menos de **30** no modo papel.

Para ser **Aprovada**, precisa passar em TODOS:
1. Retorno líquido médio por operação maior que zero.
2. Vantagem média sobre a régua do papel de pelo menos **0,30 ponto percentual** por operação.
3. Intervalo de 95% da vantagem sobre a régua todo acima de zero.
4. Placebo: a média real maior que a de pelo menos **95%** dos sorteios.
5. Vantagem sobre a régua positiva nas **duas metades** das operações (por data de entrada) e **tirando o melhor ano**.
6. ~~No diário: vantagem média sobre o BOVA11 nas mesmas datas maior que zero.~~ Desde 30/12/2026 só informa: Mudanças, item 17.

Qualquer outro resultado com amostra suficiente é **Reprovada**. Aprovada no modo papel **não** vale para outros papéis;
aprovada no modo universo vale para "ações líquidas da B3 no diário", no período testado, e ainda assim passou por um
passado que o autor da regra já conhecia.

## Contagem de variações
Cada definição diferente testada fica registrada (data, modo, resultado), aprovada ou não. A tela mostra quantas
variações já foram testadas: quanto mais variações, mais provável que uma delas passe por sorte. O número de variações
não muda os limites acima, mas é lido junto com o resultado.

## Aviso no Telegram
- Só liga depois de existir teste da definição **atual**, no mesmo timeframe (o modo universo vale para o diário).
  Desde a versão 2, em um papel só vale o teste do próprio papel (Mudanças, item 8).
  Mudar qualquer número da estratégia apaga a autorização: é preciso testar de novo.
- Teste reprovado ou inconclusivo: o app pede confirmação antes de ligar.
- O aviso sai uma vez por candle fechado e papel. O texto traz o resultado do último teste, o nível do stop e do alvo
  se a compra for na abertura seguinte, e a frase "nenhuma ordem foi enviada".
- Nenhum código de estratégia importa ou chama as funções de ordens.

## Mudanças
### 30/12/2026: teste versão 2 (escrita antes do código e antes de rodar o catálogo)
O usuário pediu dez estratégias prontas (`catalogo.md`) e estratégias em robôs. As regras de saída que as escolas ensinam
não cabiam na versão 1, e a régua dela tinha um defeito já conhecido. O que muda, e o motivo:

1. **Régua nova.** A da versão 1 ("o mesmo papel, no mesmo ano, em qualquer dia, com a mesma saída") olha o futuro: o ano
   inclui os dias antes da queda que gerou o sinal, o que premia quem compra queda (`../funil/resultado.md`: +6,97 p.p.
   para o RSI em preços aleatórios). O estudo do funil recomendou a régua do mesmo dia, e é ela que entra. A regra das
   duas réguas novas é a mesma: **o mesmo tempo comprado, sem a estratégia**.
   - **Ações da B3:** a média de todas as ações elegíveis naquele dia, compradas na mesma abertura e vendidas no mesmo dia
     em que a operação saiu (na abertura, se ela saiu por prazo ou por sinal; no fechamento, nos outros casos).
   - **Papel:** a média do mesmo papel comprado em qualquer candle do período testado e segurado pelo mesmo número de
     candles. Ainda olha o período inteiro, então favorece um pouco quem compra queda, mas cerca de 5 vezes menos que
     antes; por isso o placebo continua obrigatório.
   - Os dois lados pagam o mesmo custo. Os limites do veredito (0,30 p.p., intervalo de 95%, duas metades, melhor ano)
     não mudam.
2. **Saídas novas:** stop na mínima da montagem (do candle do passo 1 ao do sinal), na mínima dos últimos n candles ou a
   k vezes o ATR(n) da entrada; alvo de k vezes o risco (entrada − stop) ou na máxima dos n candles anteriores, que anda a
   cada candle; e venda por condição (qualquer uma da lista vale, no fechamento; a venda é na abertura seguinte). Um só
   tipo de stop e um só tipo de alvo por estratégia. Se a abertura já está no stop ou abaixo dele, ou no alvo ou acima
   dele, **não compra**. Sem dados para calcular o stop, também não compra. Stop e alvo em % continuam iguais.
3. **Condições novas** (definições exatas):
   - Média subindo (n, k): MM(n)[i] > MM(n)[i-k]. Média vira para cima: MM[i] > MM[i-1] e MM[i-1] ≤ MM[i-2]; vira para
     baixo, o contrário.
   - Média rápida cruza a lenta para cima: rápida[i-1] ≤ lenta[i-1] e rápida[i] > lenta[i]; para baixo, o contrário.
   - Volume seco (n, base, m×): média do volume dos últimos n candles (com o atual) < m × média dos `base` anteriores a eles.
   - Variação do candle de pelo menos / no máximo x%: fechamento sobre o fechamento anterior.
   - Fechamento no alto da faixa (p%): (fechamento − mínima) / (máxima − mínima) ≥ p%. Candle sem faixa não conta.
   - n fechamentos seguidos em queda: cada um menor que o anterior.
   - Rompe a mínima dos n anteriores: fechamento < menor mínima dos n candles anteriores.
   - Falso rompimento de fundo (n): mínima < menor mínima dos n anteriores e fechamento > essa mínima.
   - Volatilidade apertada: ATR(rápido) ≤ m × ATR(lento), ATR de Wilder.
   - Variação do BOVA11 no dia de pelo menos / no máximo x%: só no diário da B3, pelo mesmo dia do candle. Sem o candle do
     BOVA11 naquele dia, a condição não vale.
   - Na saída, "sinal de um indicador do app" é o sinal de **venda** dele.
4. **Placebo do universo:** cada papel embaralhado passa a ter o retorno médio diário de todos, e não o seu. Sem isso, "acima da
   média de 200" escolhe nos preços embaralhados os papéis que subiram no período inteiro, o que só se sabe depois; a regra
   disputava contra um acaso que conhecia o futuro. No modo papel nada muda.
5. **Mais números no resultado, sem efeito no veredito:** ano a ano, duração média, operações por papel por ano e a curva
   da soma das operações ao lado da régua.
6. **Testes da versão 1** continuam guardados, marcados como "régua antiga". Não autorizam aviso: é preciso testar de novo.
   Nenhum aviso estava ligado.

7. **Limpeza do diário da B3**, achada na calibração com preços sorteados, antes de qualquer resultado real:
   - Grupamentos de 15, 25 e 30 para 1 (e outras proporções) passam a ser ajustados. Sem isso, HAPV3 "subia" 1.381% em
     06/06/2025.
   - Papel que fica mais de 15 dias sem aparecer no lote padrão (recuperação judicial: AMER3, GOLL4, PCAR3, RAIZ4) volta
     como outro papel: a posição é encerrada no último fechamento e a contagem de 252 pregões recomeça.
   - IBOV11 sai do universo: é a liquidação das opções do Ibovespa, não uma ação.
   - O pregão de 26/10/2026, com aberturas até 50% abaixo da véspera, **fica**: as três fontes do app (B3, brapi e
     yfinance) concordam. Stop não protege de um salto desses, e o teste mostra isso.

8. **Aviso no Telegram:** o teste que autoriza precisa ser nas ações da B3 ou **no mesmo papel** do aviso. Na versão 1
   bastava o mesmo timeframe, o que deixava um teste em PETR4 autorizar um aviso em VALE3, contra a regra "aprovada em um
   papel não vale para os outros".
9. **Fonte do diário:** testes em um papel, robôs e avisos no diário de ações usam o arquivo oficial da B3, a mesma série
   do teste nas ações da B3. O BOVA11, que não é ação, vem do yfinance (últimos 5 anos), com os pregões mais
   recentes do arquivo da B3. O diário das ações começa um pouco antes: nessas semanas não há comparação com ele.
10. **Intradiário em um papel** (30/12/2026, antes de existir qualquer teste intradiário): o teste usava só o que o app
    guarda da brapi, de 1 a 2 meses. Passa a usar a série mais longa entre ela e a do yfinance, inteira de uma fonte só:
    60m tem quase 3 anos; 30m, 15m e 5m, 60 pregões; 1m, 8. No yfinance o primeiro candle do dia vem sem volume em muitos
    dias, e a tela avisa que as regras de volume ficam pouco confiáveis ali.
11. **Histórico curto** (mesma data): com menos de **um ano** de candles, o teste em um papel é sempre inconclusivo,
    qualquer que seja o número de operações. Cobre uma fase só do mercado, e a prova "sem o melhor ano" não tem outro ano
    com que comparar. Nenhum resultado que já existia muda.
12. **Papel que mudou de código** (mesma data): o arquivo da B3 para no código antigo (EMBR3 virou EMBJ3 em 03/11/2025). No
    teste de um papel, nos robôs e nos avisos do diário, vale então a busca normal do app, se ela tiver dados mais novos.
13. **Histórico da cripto** (mesma data, antes de qualquer teste em cripto): o teste usava os 2.000 candles que o app guarda da
    Binance (3 meses no 60m). Agora busca 20.000: uns 2 anos no 60m, tudo desde 2017 no diário. Sem mudar regra nem critério.
14. **Cisão e grupamento incomum** (mesma data, achado na conferência dos dados de `segunda-prova.md`, antes de rodar qualquer
    estratégia neles): quando a B3 muda a distribuição e a abertura salta 28% ou mais para baixo (40% ou mais para cima) fora das
    proporções usuais, o degrau sai do preço. Para baixo é cisão ou devolução de capital, e o volume não muda; para cima é
    grupamento incomum, e o volume também é ajustado. Sem isso, LAME4 "caía" 58% em 19/07/2021, quando os acionistas receberam
    ações da B2W. Nos dados de nov/2021 a dez/2026 nenhum papel da lista das 50 muda.
15. **Base longa** (mesma data; a escolha de 2012 foi escrita em `segunda-prova.md` antes de ver os dados): o diário oficial da
    B3 no app passa a começar em 02/01/2012, e não mais em nov/2021, para qualquer papel: ações, units, ETFs, FIIs, Fiagros e
    BDRs. Nenhum critério, régua ou limite muda. O que muda nos testes:
    - **Ações da B3:** 181 papéis em vez de 115, com operações de janeiro de 2013 em diante.
    - **BOVA11:** vem do mesmo arquivo da B3, no período inteiro. A parte do item 9 sobre o yfinance valia para a base curta.
    - **Papel que mudou de código:** no teste de um papel, nos robôs e nos avisos, os dois códigos formam uma série só (EMBR3 e
      EMBJ3 dão os mesmos candles). Isso substitui o item 12. No teste das ações da B3 cada código continua contando sozinho e
      recomeça os 252 pregões, como antes.
    - **Testes antigos** continuam guardados com o período deles, e a tela avisa quando um teste é da base curta.
    - **Sorte:** os 0,7% por teste foram medidos com dados de 2021 a 2026 e não foram medidos de novo na base longa.
16. **Papel parado** (mesma data, achado ao conferir o diário de fundos e BDRs, depois de rodar as doze na base longa): um papel que
    passa mais de 15 dias sem negócio pode voltar com outro preço só pelo mercado, e um dividendo no meio bastava para o app tratar
    a diferença como desdobramento. Agora, nesses casos, só conta como evento a queda a 55% do preço ou menos, ou a alta de 3 vezes
    ou mais. Conferido com o yfinance em 70 papéis: a regra antiga não acertava nenhum, e a nova acerta 66. Vale para o gráfico e
    para o teste em um papel. **O teste nas ações da B3 não muda:** ali um papel parado já era separado em dois (item 7), e o
    universo inteiro saiu idêntico com as duas regras.
17. **O BOVA11 sai da aprovação** (mesma data, a pedido do usuário, **depois** de ver os resultados): nem sempre ele quer se comparar
    com o índice, e a pergunta dele é outra, "deu lucro neste papel?". A tela passa a responder duas perguntas separadas: se deu
    lucro (só o resultado, já com o custo) e se a regra ajudou (os cinco primeiros critérios, contra o mesmo tempo comprado sem ela).
    O sexto critério vira uma comparação opcional, desligada até a pessoa pedir.
    - **Mudar um critério depois de ver resultados é o que este arquivo evita**, então foi conferido o efeito: dos 27 testes guardados,
      **nenhum** muda de veredito. Todos os reprovados falham em pelo menos um dos outros cinco. Nenhum teste foi refeito.
    - **Sorte medida de novo** (`calibrar.ts`, 600 universos sorteados, 6.000 testes, dados de nov/2021 a dez/2026): 52 aprovações com
      cinco critérios (**0,87% por teste**) e 50 com seis (0,83%). A tela usa 0,87%; os 0,7% de antes vinham de 2.100 testes.
    - **Sem o BOVA11 o teste roda igual.** Só a estratégia que olha a variação dele no dia continua precisando dele.
    - Os textos de antes ("0 de 6 critérios") ficam como foram escritos.

### 31/12/2026: teste versão 3 (escrita depois da revisão de `revisao.md` e antes de rodar as doze de novo)
O usuário pediu para procurar erros que escondam falso positivo ou falso negativo. A revisão achou os três de baixo. **Nenhuma regra de estratégia, régua, critério ou limite muda.** As doze rodam de novo uma vez, e o resultado vale qualquer que seja.

18. **Bonificação em ações e cisão pequena.** O ajuste só reconhecia saltos de 28% ou mais. Uma bonificação de 10% derruba o preço 9% sem que
    ninguém perca dinheiro, e o app contava como queda: 207 vezes desde 2012 nas ações mais negociadas (ITUB4, BBDC4, ITSA4, CMIG4 e outras).
    Isso disparava stop e sinal falsos. Agora vale a marca oficial do arquivo da B3, no primeiro pregão em que ela aparece:
    - **EB, EDB, EJB, EBS** (bonificação): a proporção vem da abertura contra o fechamento anterior: até 0,79 é bonificação de 30%; até
      0,81, 25%; até 0,86, 20%; até 0,94, 10%; até 0,98, 5%; acima disso, nada. Preço e volume mudam.
    - **EC, EDC, ECS, ERC** (cisão): se a abertura cai 2% ou mais, o degrau inteiro sai do preço; o volume fica.
    - Conferido com o Yahoo nos papéis que ainda existem: o erro médio no preço antigo cai de 11,9% para 1,1%.
    - **Continua de fora:** dividendo, juros e restituição em dinheiro (decisão do usuário), e o direito de subscrição, que não tem o tamanho no
      arquivo (20 quedas acima de 5% em 15 anos nos papéis de 10 milhões por dia ou mais).
19. **Empates.** Multiplicar os preços pelo ajuste muda a 16ª casa, e uma máxima igual ao alvo contava ou não conforme os desdobramentos que o
    papel teria anos depois. Dois números que diferem em menos de 1 parte em 1 bilhão passam a ser iguais, em todas as condições, no stop e
    no alvo, no teste e no robô.
20. **CDI ao lado de "Deu lucro?".** Três das doze davam lucro e perdiam do CDI nos mesmos dias. A tela passa a dizer quanto o CDI deu. É
    informação: não entra na aprovação.
21. **No alvo, tocar não basta.** O teste vendia no alvo quando a máxima do dia era exatamente ele. Na prática a ordem espera na fila, e pode não
    sair. Agora o preço tem de passar do alvo, no teste e no robô; no stop, tocar continua vendendo. A mudança só piora os resultados: era a
    conferência 3 da revisão, e exigir 0,05% além do alvo tirava 0,05 p.p. por operação do IFR2, que é o limite fixado lá.
22. **Testes da versão 2** continuam guardados, marcados como "teste antigo", e não autorizam aviso.
23. **Chance de aprovar por sorte, medida de novo** na base longa: 18 de 6.000 testes em preços sorteados (0,30%). É o número que a tela usa; o do
    item 17 (0,87%) era da base curta.
24. **Stop no fechamento, uma opção nova** (`stop-no-fechamento.md`, provada em 2001–2012). `exit.stopAt: 'close'`: o candle que toca no stop vende no
    fechamento dele, não no preço do stop. O stop continua valendo antes do alvo no mesmo candle, e a compra continua proibida se a abertura já vier
    no stop. O robô só vende quando o candle fecha; no toque, ele avisa uma vez. Sem a opção, nada muda, e a versão do teste continua 3. Uma
    estratégia com a opção é outra estratégia: passa pelos mesmos cinco critérios.

A regra do usuário (reprovada na versão 1) roda uma vez na versão 2 e os dois resultados ficam no registro.

**Resultado (30/12/2026):** reprovada de novo. 516 operações, +0,13% por operação, vantagem de +0,25 p.p. (intervalo de
95% de -0,19 a +0,71), placebo 97%, metades +0,51 e 0,00, BOVA11 -0,23 p.p. Cumpriu 3 dos 6 critérios. A régua antiga dava
-0,17 p.p. para a mesma regra: a diferença veio da régua e da limpeza dos dados (item 7), não da regra.
