# Compressão e estouro em ações dos Estados Unidos

Escrito em 31/12/2026, **antes** de baixar os dados. Nada abaixo muda depois de ver o resultado.

## A pergunta
Na B3 a Compressão é a única das doze com vantagem grande (+1,48 p.p. por operação em 26 anos), mas fez só 443 operações, e com isso o teste não separa vantagem de sorte (`revisao.md`, conferência 9). As mesmas regras,
sem mudar um número, funcionam em outro mercado, onde há dez vezes mais ações?

**O que já se viu:** a B3 inteira, de 2001 a 2026. Dos Estados Unidos, nada: nem os preços, nem a regra neles.

## A regra
A da biblioteca (`compressao` em `strategy-catalog.ts`): ATR 7 de até 0,75 vez o ATR 50 e fechamento acima da média de 50; depois, em até 5 candles, fechamento acima da máxima dos 10 anteriores com volume acima de
1,5 vez a média de 20. Compra na abertura seguinte; stop na mínima dos 10 últimos, alvo de 3 vezes o risco, prazo de 30 candles. Custo de 0,2%. O stop no fechamento não entra: é a regra original.

## Os dados
- **Preços:** Yahoo, pelo mesmo serviço de cotações do app, diário de 03/01/2000 a 30/12/2026, ajustado por desdobramento e sem dividendos (igual ao teste da B3).
- **Papéis:** os que hoje formam o S&P 500 e o S&P 400, mais os que saíram do S&P 500 e ainda têm preços no Yahoo (listas da Wikipédia).
- **Quem conta em cada dia:** as 500 de maior volume financeiro médio em 20 pregões, depois de 252 candles. É a mesma conta da B3, com 500 no lugar de 50. Compras de 2001 em diante.
- **Limpeza:** fora os candles sem preço ou sem volume; máxima e mínima passam a conter abertura e fechamento. Saltos com cara de desdobramento sem ajuste são listados e conferidos **antes** de rodar a regra.

**Falta quem quebrou ou foi comprado.** Medi o efeito na B3, onde há todos: usar só quem ainda é negociado sobe a média por operação (de +3,91% para +4,42%), mas não a vantagem (de +1,48 para +0,73; só com as
100 maiores de hoje, +1,29). O mesmo em Cruzamento, Tartarugas e Setup: a vantagem fica igual ou cai. Então a **vantagem** vale como prova aqui, e a **média** não: ela sai inflada.

## Passa se
1. cumpre os cinco critérios do app (média positiva; vantagem de 0,30 p.p. ou mais; intervalo de 95% acima de zero; ganha de 95% dos preços embaralhados; positiva nas duas metades e sem o melhor ano); e
2. a vantagem é positiva em três dos quatro períodos: 2001–2007, 2008–2013, 2014–2019 e 2020–2026.

**O que este teste consegue ver:** espero umas 4 mil operações e um intervalo de mais ou menos 0,5 p.p. Uma vantagem de 0,8 p.p. ou mais deve aparecer; uma de 0,3 a 0,5 pode ficar sem resposta.

| Resultado | O que faço |
|---|---|
| Passa | a regra ganha prova independente. Na B3 ela continua sem aprovação automática (o teste de lá é o de lá), e a nota dela na biblioteca diz que foi confirmada nos Estados Unidos |
| O teto do intervalo fica abaixo de 0,30 p.p. | não vale o trabalho lá fora, e o número da B3 passa a ser lido como sorte provável. Assunto encerrado |
| Qualquer outro | sem resposta, e fica escrito assim. Não testo variações para "ajudar" |

Uma rodada. As contas são refeitas em Python, sem código do app. Só para informar: juros americanos nos mesmos dias, e a conta com as 50 mais negociadas.

---

## Dados, conferidos antes de rodar a regra (31/12/2026)
- 1.215 papéis pedidos (900 das listas de hoje e 315 que saíram do S&P 500), 1.000 com preços no Yahoo. Entram na base 965, e 943 estiveram na lista das 500 em algum dia. Todo dia, desde o fim de 2000, há 500 ou mais.
- Saíram 16.651 candles sem preço ou sem volume.
- **Saltos:** 143 aberturas de 30% para baixo ou 50% para cima em papéis da lista. Quase todos são reais (setembro de 2001, 2008, março de 2020, biotecnologia). Nove são cisões que o Yahoo não ajustou, e saem do preço como as da B3:
  Rockwell (07/2001), Equifax (07/2001), FMC (01/2002), Tyco (07/2007), Altria (03/2008), FIS (07/2008), Encana (12/2009), Expedia (12/2011) e Kraft (10/2012).
- **Ficam como estão:** dividendos especiais em dinheiro (Weyerhaeuser 2010, Keurig 2018 e outros), pela mesma regra da B3, e cisões com degrau menor que 30%, que não dá para separar de uma queda. São o limite conhecido dos dados.
- **Ensaio:** com os preços da B3 no mesmo formato, `fora.ts` e `conferir_fora.py` dão os mesmos números (442 operações, vantagem de +1,511).

## Resultado (31/12/2026, uma rodada)
**Não passou. Pela tabela, fica sem resposta, mas inclinado para o "não".** `conferir_fora.py` dá os mesmos números.

| | Estados Unidos, 2001–2026 | B3, 2001–2026 |
|---|---|---|
| Operações | 4.286 | 443 |
| Acerto | 48% | 56% |
| Média por operação | +0,98% (inflada, ver acima) | +3,91% |
| Juros nos mesmos dias | +0,12% | +1,09% |
| **Vantagem (intervalo de 95%)** | **+0,26 p.p. (-0,15 a +0,65)** | +1,48 p.p. (+0,24 a +2,83) |
| Preços embaralhados | ganha de 37% | ganha de 83% |
| Metades; sem o melhor ano | +0,51 e +0,01; sem 2009, +0,06 | +1,12 e +1,85; sem 2016, +1,00 |
| Critérios do app | 2 de 5 (média e metades) | 4 de 5 |

| Compras | Operações | Vantagem (intervalo de 95%) |
|---|---|---|
| 2001–2007 | 1.386 | +0,16 (-0,53 a +0,92) |
| 2008–2013 | 1.300 | +0,95 (+0,20 a +1,81) |
| 2014–2019 | 809 | +0,03 (-0,42 a +0,47) |
| 2020–2026 | 791 | -0,45 (-1,54 a +0,64) |

- **O que dá para dizer:** uma vantagem do tamanho da que se viu na B3 não existe lá: o teto do intervalo é +0,65. Se houver alguma, é pequena, e a melhor estimativa (+0,26) já fica abaixo do mínimo de 0,30.
- **Quase tudo veio de 2009**, a recuperação depois da crise. Sem ele sobra +0,06, e a segunda metade é zero.
- **O critério 2 passa** (positiva em três dos quatro períodos), mas com +0,03 em um deles.
- **O que não dá para dizer:** que é zero. O teto passa de 0,30 e, pela regra escrita antes, o assunto não se encerra como "não vale".
- Na B3 a vantagem também se concentra: +5,61 em 2014–2019 e entre -0,13 e +1,10 nos outros três períodos. As duas concentrações são em épocas diferentes, o que combina mais com sorte do que com uma regra que funciona sempre.

- **Só para informar, com as 50 mais negociadas por dia:** 398 operações, +0,50 p.p. (-0,61 a +1,62). Também não decide nada.

**Consequência:** nada muda no app, e não testo variações da regra. A Compressão deixa de ser candidata a "falta só amostra".
