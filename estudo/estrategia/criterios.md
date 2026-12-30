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
  diante, com ajuste de desdobramentos). Um papel só entra num dia se tiver 252 pregões ou mais de histórico e estiver
  entre os **50 de maior volume financeiro médio de 20 dias daquele dia** (a lista é a do dia, não a de hoje, para não
  esconder os papéis que deixaram de existir). Sinal fora dos dias em que o papel era elegível não conta.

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
6. No diário: vantagem média sobre o BOVA11 nas mesmas datas maior que zero.

Qualquer outro resultado com amostra suficiente é **Reprovada**. Aprovada no modo papel **não** vale para outros papéis;
aprovada no modo universo vale para "ações líquidas da B3 no diário", no período testado, e ainda assim passou por um
passado que o autor da regra já conhecia.

## Contagem de variações
Cada definição diferente testada fica registrada (data, modo, resultado), aprovada ou não. A tela mostra quantas
variações já foram testadas: quanto mais variações, mais provável que uma delas passe por sorte. O número de variações
não muda os limites acima, mas é lido junto com o resultado.

## Aviso no Telegram
- Só liga depois de existir teste da definição **atual**, no mesmo timeframe (o modo universo vale para o diário).
  Mudar qualquer número da estratégia apaga a autorização: é preciso testar de novo.
- Teste reprovado ou inconclusivo: o app pede confirmação antes de ligar.
- O aviso sai uma vez por candle fechado e papel. O texto traz o resultado do último teste, o nível do stop e do alvo
  se a compra for na abertura seguinte, e a frase "nenhuma ordem foi enviada".
- Nenhum código de estratégia importa ou chama as funções de ordens.

## Mudanças
(nenhuma)
