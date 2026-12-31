# Catálogo de estratégias: 5 clássicas e 5 autorais

Escrito em 30/12/2026, **antes** de existir o código das condições novas e antes de rodar qualquer uma. Cada estratégia
roda **uma vez** nas ações líquidas da B3 (diário) e o resultado entra em `../registro.md`, aprovado ou não. Nenhum
número muda depois de ver o resultado. Os números são os que as escolas ensinam ou, nas autorais, números redondos
escolhidos sem olhar os dados.

O teste, a régua e o veredito são os de `criterios.md`. Como são dez de uma vez, uma aprovação sozinha pode ser sorte:
ela é lida junto com a taxa de aprovação medida em preços aleatórios (abaixo) e ainda passa pela segunda prova.

## Regras de todas
Só compra. O sinal vale no fechamento; a compra é na abertura seguinte; custo de 0,2% por operação. As escolas costumam
entrar por ordem na máxima do candle ("compra no rompimento"); aqui o app espera o **fechamento** acima dela, porque só
trabalha com candles fechados. É uma diferença do ensino original e vale para as estratégias 2 e 3.

## Clássicas

### 1. Cruzamento de médias 9 × 21 (tendência)
- **Origem:** o primeiro sistema de quase toda cartilha de análise técnica.
- **Ideia:** a média rápida passar a lenta marca o começo de uma tendência; o cruzamento contrário marca o fim.
- **Compra:** EMA 9 cruza a EMA 21 para cima.
- **Saída:** EMA 9 cruza a EMA 21 para baixo, ou stop na mínima dos últimos 10 candles.
- **Adaptação:** o stop é meu; muitas cartilhas saem só no cruzamento.

### 2. Setup 9.1, de Larry Williams (tendência)
- **Origem:** o setup de média de 9 mais ensinado no Brasil.
- **Ideia:** a média de 9 que vinha caindo e vira para cima mostra a troca de mãos; o rompimento confirma.
- **Compra:** passo 1, a EMA 9 vira para cima; passo 2, fechamento acima da máxima desse candle com a EMA 9 ainda
  subindo. Janela de 5 candles.
- **Saída:** EMA 9 vira para baixo, ou stop na mínima da montagem (do candle da virada ao do sinal).

### 3. Ponto Contínuo (retração)
- **Origem:** recuo até a média de 21 em tendência de alta, das escolas brasileiras de análise técnica.
- **Ideia:** em tendência, a média de 21 funciona como suporte móvel: quem perdeu a alta compra no recuo.
- **Compra:** passo 1, EMA 21 subindo (acima do valor de 5 candles antes) e o candle toca nela; passo 2, fechamento
  acima da máxima desse candle. Janela de 5 candles.
- **Saída:** stop na mínima da montagem; alvo de 2 vezes o risco.
- **Adaptação:** as fontes não dão alvo fixo; 2 vezes o risco é escolha minha.

### 4. IFR2 (retorno à média)
- **Origem:** RSI de 2 períodos de Larry Connors, popularizado aqui como IFR2 pelo Stormer.
- **Ideia:** quedas muito curtas dentro de uma tendência de alta costumam ser exagero e voltam em poucos dias.
- **Compra:** IFR 2 entre 0 e 25 com fechamento acima da média simples de 200.
- **Saída:** no preço da máxima dos 2 candles anteriores (alvo que anda a cada dia); prazo de 7 candles; stop de 3 vezes
  o ATR 14.
- **Adaptação:** o original não usa stop. Coloquei um bem largo porque o estudo do funil mostrou que, sem stop, poucas
  perdas enormes comem os ganhos.

### 5. Rompimento de 20 dias, das Tartarugas (tendência)
- **Origem:** Richard Donchian e o Sistema 1 das Tartarugas (Richard Dennis).
- **Ideia:** grandes movimentos começam rompendo o canal; muitas perdas pequenas são pagas por poucos ganhos grandes.
- **Compra:** fechamento acima da máxima dos 20 candles anteriores.
- **Saída:** fechamento abaixo da mínima dos 10 candles anteriores, ou stop de 2 vezes o ATR 20. Sem alvo.
- **Adaptação:** sem a regra de pular o sinal depois de um ganho, sem aumentar a posição e só na compra.

## Autorais
Cada uma parte de um motivo econômico diferente para o preço continuar ou voltar. Onde a ideia tem parente conhecido,
está dito.

### 6. Mola: falso rompimento de fundo (reversão)
- **Hipótese:** abaixo do fundo de 20 dias há muitos stops juntos. Se o preço vai lá, dispara as vendas e **fecha de
  volta** acima do fundo, perto da máxima do dia, quem precisava vender já vendeu.
- **Parente conhecido:** o "spring" de Wyckoff.
- **Compra:** a mínima fura a mínima dos 20 candles anteriores e o fechamento volta para cima dela; fechamento nos 40%
  de cima da faixa do dia (posição de 60% ou mais); acima da média simples de 200.
- **Saída:** stop na mínima do candle; alvo de 2 vezes o risco; prazo de 15 candles.

### 7. Compressão e estouro (volatilidade)
- **Hipótese:** a volatilidade anda em ciclos: depois de um período apertado vem um largo. A tendência diz para que lado
  é mais provável, e o volume mostra que alguém entrou.
- **Parente conhecido:** o "squeeze" das Bandas de Bollinger.
- **Compra:** passo 1, ATR 7 de no máximo 0,75 vez o ATR 50, acima da média simples de 50; passo 2, fechamento acima da
  máxima dos 10 candles anteriores com volume acima de 1,5 vez a média de 20. Janela de 5 candles.
- **Saída:** stop na mínima dos últimos 10 candles; alvo de 3 vezes o risco; prazo de 30 candles.

### 8. Choque de notícia (reação lenta)
- **Hipótese:** uma notícia boa e inesperada não entra toda no preço no primeiro dia, porque fundos grandes levam
  semanas para montar posição. Alta forte, volume muito acima do normal e fechamento perto da máxima são o rastro disso.
- **Parente conhecido:** a deriva depois de resultados, descrita na literatura acadêmica desde os anos 1960.
- **Compra:** alta de 4% ou mais no candle, volume acima de 3 vezes a média de 20 e fechamento nos 30% de cima da faixa
  do dia (posição de 70% ou mais).
- **Saída:** stop na mínima do candle; prazo de 40 candles. Sem alvo.

### 9. Recuo sem vendedores (retração)
- **Hipótese:** recuo com volume secando é falta de comprador por uns dias, não chegada de vendedor. Quando o volume
  volta junto com a alta, a tendência retoma.
- **Parente conhecido:** o teste sem oferta de Wyckoff.
- **Compra:** passo 1, três fechamentos seguidos em queda, volume médio desses 3 candles abaixo de 0,8 vez o dos 20
  anteriores, acima da média simples de 50 e ela subindo (acima do valor de 10 candles antes); passo 2, fechamento acima
  da máxima do candle anterior com volume acima da média dos 3 anteriores. Janela de 5 candles.
- **Saída:** stop na mínima da montagem; alvo de 2 vezes o risco; prazo de 20 candles.

### 10. Força em dia ruim (fluxo)
- **Hipótese:** ação que sobe com volume num dia em que o mercado cai mostra um comprador com pressa e ordem grande, que
  leva dias para terminar.
- **Parente conhecido:** a força relativa, comprar quem resiste quando o mercado cai.
- **Compra:** BOVA11 cai 1% ou mais no dia; a ação sobe 1% ou mais, com volume acima de 1,2 vez a média de 20 e acima da
  média simples de 50.
- **Saída:** stop de 2 vezes o ATR 14; prazo de 10 candles.

## Antes de rodar nos preços reais: preços sorteados
As dez rodam primeiro em universos onde não há nada a explorar (`calibrar.ts`): cada pregão recebe a sessão de outro
pregão qualquer, a mesma para todos os papéis e para o BOVA11, e todos os papéis ficam com o mesmo retorno médio diário. A
vantagem média de cada uma tem de ficar perto de zero; se não ficar, o erro é do teste, e ele é corrigido antes.

**Resultado (30/12/2026, 210 universos, 2.100 testes):** vantagem média entre -0,13 e +0,04 p.p. por operação nas nove
estratégias com amostra (o erro de cada média é de até 0,08). A 7 dá só 19 operações por universo e não diz nada (+0,39,
com erro de 0,27): sem a ordem dos dias não há período apertado. **Taxa de aprovação por sorte: 0,7% por teste** (15 em
2.100), ou cerca de **7% de chance de ao menos uma em dez** ser aprovada sem ter vantagem nenhuma.

As primeiras rodadas serviram para achar e corrigir defeitos do teste e dos dados, descritos em "Mudanças" de
`criterios.md`: grupamentos sem ajuste, papéis que somem e voltam, o IBOV11 no meio das ações e a forma de igualar a
tendência dos papéis no sorteio.

## Segunda prova, só para as aprovadas
Uma aprovada roda, com a mesma definição, no diário da B3 de 2012 a outubro de 2021, período que o app não usa. Para se
manter como aprovada no registro ela precisa ter ali média líquida e vantagem sobre a régua acima de zero. Isso não muda
a etiqueta do app, que é do teste dele; muda o que está escrito aqui e o que é dito ao usuário.

**Desde 30/12/2026 esse período deixou de ser reserva:** o app passou a ter o diário desde 2012 (`criterios.md`, item 15) e testa
nele também. Se uma estratégia for aprovada daqui para a frente, a prova independente são os robôs de teste, com pregões que
ainda não aconteceram, ou arquivos da B3 anteriores a 2012. A escolha é escrita antes de rodar.

## Resultado (30/12/2026, uma rodada cada, depois de tudo acima estar escrito)
Ações líquidas da B3 no diário, 115 papéis. Dados de 22/11/2021 a 29/12/2026; como um papel só entra depois de 252
pregões, as operações vão de novembro de 2022 a dezembro de 2026. Custo de 0,2% incluído em tudo.

| # | Estratégia | Operações | Acerto | Média por operação | Vantagem (intervalo de 95%), p.p. | Placebo | Contra o BOVA11, p.p. | Fator de lucro | Critérios cumpridos | Veredito |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Cruzamento 9 × 21 | 1.068 | 29% | -0,51% | -0,18 (-0,92 a +0,51) | 27% | -1,13 | 0,87 | 0 de 6 | reprovada |
| 2 | Setup 9.1 | 2.529 | 33% | -0,07% | +0,03 (-0,19 a +0,24) | 83% | -0,27 | 0,97 | 0 de 6 | reprovada |
| 3 | Ponto Contínuo | 1.075 | 34% | -0,40% | -0,12 (-0,55 a +0,34) | 30% | -0,66 | 0,89 | 0 de 6 | reprovada |
| 4 | IFR2 | 2.399 | 64% | -0,37% | -0,02 (-0,20 a +0,15) | 3% | -0,23 | 0,74 | 0 de 6 | reprovada |
| 5 | Tartarugas 20 | 898 | 32% | -0,88% | -0,27 (-0,97 a +0,46) | 13% | -1,22 | 0,79 | 0 de 6 | reprovada |
| 6 | Mola | 442 | 39% | +0,08% | +0,33 (-0,02 a +0,70) | 93% | +0,10 | 1,05 | 4 de 6 | reprovada |
| 7 | Compressão e estouro | 19 | 53% | +0,30% | -1,53 (-4,75 a +1,35) | 53% | -1,98 | 1,08 | 1 de 6 | inconclusiva |
| 8 | Choque de notícia | 84 | 36% | -0,57% | -0,25 (-3,17 a +2,82) | 37% | -1,10 | 0,90 | 0 de 6 | inconclusiva |
| 9 | Recuo sem vendedores | 198 | 37% | -0,49% | -0,12 (-1,20 a +0,85) | 27% | -0,56 | 0,84 | 0 de 6 | reprovada |
| 10 | Força em dia ruim | 106 | 46% | +0,46% | +0,20 (-1,25 a +1,72) | 100% | +0,03 | 1,15 | 3 de 6 | reprovada |

**Nenhuma foi aprovada.** A segunda prova era só para as aprovadas, então não foi rodada aqui.

**Depois disto, no mesmo dia:** o usuário pediu a segunda prova para a Mola e para a regra dele, mesmo sem aprovação. As duas
rodaram uma vez em 2012–2021 e **nenhuma passou**: a Mola perdeu 0,62% por operação, com vantagem de -0,11 p.p.
(`segunda-prova.md`).

### O que dá para dizer
- **As cinco clássicas**, com as adaptações descritas acima, perderam dinheiro depois do custo. O intervalo de todas passa
  pelo zero: não dá para separar nenhuma de comprar todas as ações líquidas nas mesmas datas, sem regra.
- **Acertar muito não é ganhar:** a IFR2 acertou 64% das vezes e teve o pior fator de lucro das dez, porque a perda média
  foi 2,3 vezes o ganho médio.
- **A Mola foi a que chegou mais perto**, mas falhou no intervalo e no placebo. Como ela é a melhor de dez, parte do que
  mostrou é sorte de quem é escolhido depois.
- **Força em dia ruim** passou no placebo, mas perdeu na primeira metade (-1,46) e ganhou na segunda (+1,87): são 106
  operações, pouco para saber.
- **Compressão e estouro** quase não acontece com essas exigências: 19 operações em quatro anos em 115 papéis.
- **2026 foi ruim para quem segue tendência:** -3,64% por operação no cruzamento 9 × 21 e -4,08% nas Tartarugas.

### O que não fazer com isto
Mexer nos números da Mola até ela passar. Uma variação nova é uma ideia nova: entra em `registro.md`, com os números
escritos antes de rodar, e aumenta a chance de aprovação por sorte. A prova que valia para ela era a que ninguém tinha visto,
e ela não passou (`segunda-prova.md`).

### Conferência
`conferir.py` refaz as estratégias 1, 4, 5 e 6 e a regra do usuário em Python, sem nenhum código do app, a partir dos dados e destes textos.
Operações, acerto, média, vantagem e fator de lucro saíram iguais até a última casa mostrada. Na base longa (tabela abaixo) também, com
os 181 papéis.

## Resultado na base longa (30/12/2026, 09:46, uma rodada cada)
Ações líquidas da B3 no diário, 181 papéis, dados de 02/01/2012 a 29/12/2026, com operações de janeiro de 2013 em diante. As
definições são as mesmas, e as duas regras do usuário entram na tabela. Custo de 0,2% incluído em tudo.

O período contém os que já tinham sido vistos, então isto **não é prova independente**. Serve para comparar as doze nas mesmas
condições. A escolha de 2012 e a de rodar uma vez cada foram escritas antes, em `segunda-prova.md`.

| # | Estratégia | Operações | Acerto | Média por operação | Vantagem (intervalo de 95%), p.p. | Placebo | Contra o BOVA11, p.p. | Fator de lucro | Critérios cumpridos | Veredito |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Cruzamento 9 × 21 | 3.607 | 31% | +0,53% | -0,08 (-0,48 a +0,34) | 73% | -0,58 | 1,15 | 1 de 6 | reprovada |
| 2 | Setup 9.1 | 8.868 | 32% | -0,12% | -0,06 (-0,18 a +0,07) | 27% | -0,19 | 0,95 | 0 de 6 | reprovada |
| 3 | Ponto Contínuo | 3.670 | 35% | -0,06% | -0,09 (-0,37 a +0,20) | 30% | -0,34 | 0,98 | 0 de 6 | reprovada |
| 4 | IFR2 | 8.780 | 65% | -0,13% | +0,07 (-0,02 a +0,17) | 30% | +0,02 | 0,91 | 2 de 6 | reprovada |
| 5 | Tartarugas 20 | 2.897 | 35% | +0,39% | -0,12 (-0,52 a +0,28) | 67% | -0,57 | 1,10 | 1 de 6 | reprovada |
| 6 | Mola | 1.590 | 35% | -0,40% | +0,05 (-0,18 a +0,28) | 17% | -0,03 | 0,81 | 0 de 6 | reprovada |
| 7 | Compressão e estouro | 156 | 62% | +5,59% | +2,46 (-0,16 a +5,17) | 97% | +2,55 | 2,68 | 5 de 6 | reprovada |
| 8 | Choque de notícia | 294 | 33% | +0,24% | +0,03 (-1,40 a +1,49) | 53% | -0,26 | 1,05 | 1 de 6 | reprovada |
| 9 | Recuo sem vendedores | 737 | 38% | -0,24% | -0,15 (-0,62 a +0,32) | 33% | -0,30 | 0,92 | 0 de 6 | reprovada |
| 10 | Força em dia ruim | 631 | 44% | -0,53% | -0,36 (-1,05 a +0,32) | 3% | -0,40 | 0,84 | 0 de 6 | reprovada |
| — | Recuo na EMA 21 com rompimento (do usuário) | 2.058 | 35% | -0,08% | +0,11 (-0,13 a +0,36) | 67% | -0,03 | 0,97 | 1 de 6 | reprovada |
| — | Estratégia 2 (do usuário): fechamento acima da EMA 21, stop 4%, alvo 8% | 7.284 | 34% | -0,21% | -0,10 (-0,23 a +0,03) | 7% | -0,26 | 0,93 | 0 de 6 | reprovada |

**Nenhuma foi aprovada.** Agora todas têm operações de sobra para um veredito: não há mais inconclusiva.

### O que dá para dizer
- **Ganhar dinheiro não é ganhar do mercado.** Cruzamento 9 × 21, Tartarugas e Choque de notícia ficaram no azul depois do
  custo, mas o BOVA11 nas mesmas datas rendeu de 0,26 a 0,58 p.p. a mais por operação.
- **O que parecia bom em 2022–2026 não se repetiu.** A Mola foi de +0,33 para +0,05 p.p., e Força em dia ruim, de +0,20 para
  -0,36, com o placebo indo de 100% para 3%. Eram amostras pequenas.
- **Compressão e estouro** cumpriu cinco critérios e falhou no intervalo, que ainda inclui o zero. Três fatos pesam contra ela:
  - Dez das 156 operações fazem 92% da vantagem. Sem elas, sobram +0,21 p.p.
  - O ganho é de 2015 a 2020: +5,11 p.p. em 105 operações. Nos outros anos são -2,99 em 51, e de nov/2021 em diante, -3,66 em 25.
  - Ela é a melhor de doze, escolhida depois de ver o resultado.

  Ela dá umas 11 operações por ano na lista inteira, então confirmar com robôs levaria anos. As contas desta lista são só
  descrição: nada nela muda, e nenhuma variação é proposta por causa delas.

## Resultado com o teste versão 3 (31/12/2026, uma rodada cada)
As mesmas definições e a mesma base (181 papéis, 02/01/2012 a 29/12/2026), depois das correções dos itens 18 a 21 de `criterios.md`: bonificações e cisões pequenas,
empates de arredondamento e alvo que precisa ser passado. **Esta tabela vale no lugar da anterior.** O CDI é o dos mesmos dias de cada operação, só para informar.

| # | Estratégia | Operações | Acerto | Média por operação | CDI | Vantagem (intervalo de 95%), p.p. | Placebo | Fator de lucro | Metades | Critérios | Veredito |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Cruzamento 9 × 21 | 3.631 | 31% | +0,61% | +0,89% | -0,05 (-0,45 a +0,36) | 80% | 1,17 | +0,12 e -0,22 | 1 de 5 | reprovada |
| 2 | Setup 9.1 | 8.894 | 32% | -0,09% | +0,26% | -0,05 (-0,18 a +0,07) | 33% | 0,96 | -0,01 e -0,10 | 0 de 5 | reprovada |
| 3 | Ponto Contínuo | 3.667 | 35% | +0,01% | +0,53% | -0,06 (-0,35 a +0,23) | 30% | 1,00 | +0,12 e -0,25 | 1 de 5 | reprovada |
| 4 | IFR2 | 8.924 | 65% | -0,15% | +0,10% | +0,04 (-0,05 a +0,13) | 20% | 0,89 | +0,10 e -0,02 | 0 de 5 | reprovada |
| 5 | Tartarugas 20 | 2.906 | 35% | +0,46% | +0,84% | -0,12 (-0,52 a +0,28) | 67% | 1,12 | +0,19 e -0,44 | 1 de 5 | reprovada |
| 6 | Mola | 1.640 | 35% | -0,40% | +0,16% | +0,02 (-0,21 a +0,26) | 7% | 0,81 | -0,16 e +0,21 | 0 de 5 | reprovada |
| 7 | Compressão e estouro | 149 | 62% | +5,81% | +0,75% | +2,77 (-0,06 a +5,77) | 100% | 2,73 | +4,48 e +1,08 | 4 de 5 | reprovada |
| 8 | Choque de notícia | 294 | 33% | +0,27% | +0,77% | -0,02 (-1,45 a +1,44) | 47% | 1,06 | +1,33 e -1,36 | 1 de 5 | reprovada |
| 9 | Recuo sem vendedores | 753 | 38% | -0,23% | +0,32% | -0,15 (-0,61 a +0,30) | 33% | 0,93 | -0,45 e +0,14 | 0 de 5 | reprovada |
| 10 | Força em dia ruim | 633 | 44% | -0,53% | +0,28% | -0,39 (-1,07 a +0,29) | 3% | 0,84 | +0,28 e -1,05 | 0 de 5 | reprovada |
| — | Recuo na EMA 21 com rompimento (do usuário) | 2.109 | 36% | -0,04% | +0,32% | +0,11 (-0,13 a +0,36) | 83% | 0,99 | +0,15 e +0,08 | 1 de 5 | reprovada |
| — | Estratégia 2 (do usuário) | 7.302 | 34% | -0,19% | +0,27% | -0,11 (-0,24 a +0,02) | 10% | 0,93 | -0,28 e +0,06 | 0 de 5 | reprovada |

**Nenhuma foi aprovada, e nenhuma mudou de lado por causa dos erros.** Só a Compressão rendeu mais que o CDI dos mesmos dias. `conferir.py` refaz agora as doze, sem código do
app, com os mesmos números. A Compressão foi levada a 2001–2012 em `terceira-prova.md`: nem confirmada, nem descartada.
