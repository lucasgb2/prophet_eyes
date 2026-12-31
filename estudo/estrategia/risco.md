# Estudo de risco: quando ficar de fora, quanto pôr em cada operação

Escrito em 31/12/2026, **antes** de rodar. Nada abaixo muda depois de ver um resultado.

## Por que
O usuário pediu desempenho melhor ou gestão de risco melhor. Os testes do app olham a média por operação, como se o dinheiro nunca acabasse.
Uma pessoa tem um capital só, poucas posições, e o que ela sente é a **queda da carteira**. As doze estratégias só compram, então perdem todas
juntas quando a bolsa cai: é ali que a gestão de risco pode ajudar. Nenhum tamanho de posição cria ganho onde a regra não tem.

**O que já se sabia ao escrever:** o resultado por operação das doze de 2013 a 2026 (`catalogo.md`); que comprar as 50 da lista rende menos que o CDI
no mesmo tempo; e a força relativa de `../forca/`, reprovada, que ganhou das 50 iguais em 2013–2020 e em 2021–2026, mas perdeu do CDI na
segunda. Nada foi visto com filtro de mercado nem com capital limitado, em período nenhum.

## Dados
A série de 2000 a 2026 de `terceira-prova.md`. **Três períodos, olhados separados:** 2001–2012, 2013–2020 e 2021–2026. CDI do Banco Central (série
12). Ibovespa do Yahoo. Preços sem dividendos: a conta contra o CDI e o Ibovespa, que os inclui, é dura com as carteiras.

## A carteira
Capital de 100, sem alavancagem. No máximo **10 posições**, uma por papel, cada uma com **10%** do patrimônio do fechamento anterior (ou o que
houver em caixa). Mais sinais que vagas: entram os mais negociados. O dinheiro parado rende CDI. Compra, stop, alvo, vendas e custo de 0,2% são
os do teste do app; com vagas de sobra, as operações têm de ser exatamente as dele. Queda máxima medida nos fechamentos de cada dia.

## As três perguntas

### 1. Só comprar com o mercado em alta (filtro)
**Regra:** uma compra só sai se, no fechamento do sinal, o Ibovespa estiver acima da média simples dele de 200 pregões. Posição aberta segue as saídas
dela. **Motivo:** quedas grandes demoram meses, e a média de 200 é a versão de manual dessa ideia.

**Passa se, na média das doze:**
1. a queda máxima fica em 3/4 ou menos da queda sem filtro, nos três períodos;
2. o retorno anual não piora mais que 0,5 p.p., nos três períodos;
3. nos 26 anos, retorno anual ÷ queda máxima fica acima de 95% dos **filtros deslocados** (a mesma sequência de dias dentro e fora, começando em
   outra data). Sem isso, o ganho pode vir só de ficar menos tempo comprado;
4. retorno ÷ queda melhora em nove das doze ou mais, nos 26 anos.

### 2. Arriscar o mesmo em cada operação (tamanho)
**Regra:** cada posição arrisca 0,5% do patrimônio até o stop, com teto de 10% do patrimônio. Stop longe, posição menor. **Motivo:** quem oscila muito
continua oscilando muito (correlação de 0,65 entre as metades, em `../registro.md`), então dá para igualar o risco antes.

**A comparação justa** é com a carteira de tamanho fixo encolhida até ter a **mesma exposição média**; senão, ganha quem fica mais em caixa.

**Passa se, na média das doze:**
1. a queda máxima é menor que a da carteira encolhida, nos três períodos;
2. o retorno anual não é mais que 0,25 p.p. pior que o dela, nos três períodos;
3. a queda é menor em nove das doze ou mais, nos 26 anos.

### 3. Uma carteira mensal: as mais fortes, e só com o mercado em alta
**Regra:** a de `../forca/criterios.md`, sem mudar nada: no último pregão do mês, entre as 50 da lista, as 10 que mais subiram em 12 meses sem contar o
último; partes iguais; troca na abertura seguinte; 0,1% sobre cada valor comprado ou vendido. **A única novidade:** se o Ibovespa fecha o mês abaixo
da média de 200, tudo vai para o CDI até o mês seguinte. **Motivo:** a força relativa escolhe papéis e o filtro escolhe quando; é o "momento duplo"
da literatura.

**Passa se, em cada um dos três períodos:**
1. rende mais por ano que o CDI;
2. rende mais que o Ibovespa;
3. rende mais que as 50 em partes iguais com o mesmo filtro;
4. a queda máxima é menor que a do Ibovespa;
5. sem o melhor ano, continua acima do CDI.

E, nos 26 anos: 6. rende mais que 95% de 1.000 carteiras de 10 papéis sorteados da lista, com o mesmo filtro.

## Informado, sem decidir nada
Cada estratégia sozinha; as duas regras juntas; o retorno das doze por operação com o mercado acima e abaixo da média; quanto os dividendos somariam,
estimados pelas marcas da B3; e quantas vezes o filtro entra e sai.

## Leitura
| Quando | O que eu digo e faço |
|---|---|
| 1 passa | entra no app como condição nova ("mercado em alta"), para usar nas estratégias; nada liga sozinho |
| 1 passa só na queda | digo que serve para cair menos, não para ganhar mais |
| 2 passa | sugiro o tamanho por risco; o app já calcula |
| 3 passa nos seis | proponho uma tela para acompanhar sem dinheiro; é o passado, e com 1 carteira em 26 anos a incerteza é grande |
| Não passa | fica escrito, e não se tenta de novo com outros números |

## Conferência do programa, antes de olhar os resultados
1. Com vagas de sobra e sem filtro, as operações são as do app, uma a uma, nas doze.
2. Em preços sorteados, a carteira das mais fortes rende o mesmo que as 50 iguais.
3. As contas principais são refeitas em Python, sem o código daqui.

---

# Resultado (31/12/2026, uma rodada)
**Nenhuma das três passou inteira. Nada entra no app.** Dois achados ficam: arriscar o mesmo em cada operação diminuiu a queda nos três períodos, e a força relativa escolhe papéis
melhor que o acaso, mas desde 2021 nem ela ganha do CDI.

## Conferência
Com vagas de sobra, as operações são as do app nas doze, uma a uma. Em 54 mercados sorteados, as 10 mais fortes renderam 0,6 ponto ao ano a menos que as 50 iguais, que é
o custo esperado de ter 10 papéis em vez de 50. `conferir_risco.py`, sem código daqui nem do app, dá o mesmo retorno e a mesma queda nas doze (sem filtro, com filtro e com risco igual) e na
carteira mensal.

| Para comparar | 2001–2012 | 2013–2020 | 2021–2026 | 26 anos |
|---|---|---|---|---|
| CDI, ao ano | 14,4% | 8,8% | 11,4% | 12,0% |
| Ibovespa, ao ano (queda máxima) | 12,2% (60%) | 8,8% (47%) | 5,9% (26%) | 9,7% (60%) |

## 1. Só comprar com o mercado em alta: não passou
Média das doze carteiras, sem o filtro → com ele:

| | 2001–2012 | 2013–2020 | 2021–2026 | 26 anos |
|---|---|---|---|---|
| Retorno ao ano | 7,4 → 10,9% | 5,6 → 5,7% | -0,3 → 0,3% | 4,9 → 6,7% |
| Queda máxima | 37,8 → 24,4% | 26,8 → 22,1% | 31,8 → 29,0% | 45,4 → 38,4% |
| Queda com ÷ sem (limite 0,75) | 0,64 | **0,82** | **0,91** | |

O retorno não piorou, e retorno ÷ queda melhorou nas doze. Mas a queda só diminuiu o bastante em 2001–2012, e **o filtro de verdade ganha de só 35% dos filtros deslocados** (limite 95%): a mesma
quantidade de dias fora, em datas quaisquer, faz igual ou melhor. O que ajuda é ficar menos tempo comprado, não a média de 200. Por operação, descontado o CDI, comprar com o mercado acima da média foi
melhor em 16 de 36 casos (doze estratégias, três períodos): cara ou coroa. O filtro trocou de lado 214 vezes em 26 anos.

## 2. Arriscar o mesmo em cada operação: não passou, por pouco
Carteira de tamanho fixo com a mesma exposição média → risco igual:

| | 2001–2012 | 2013–2020 | 2021–2026 | 26 anos |
|---|---|---|---|---|
| Retorno ao ano | 9,5 → 10,7% | 5,7 → 5,4% | 2,2 → 3,2% | 6,6 → 7,3% |
| Queda máxima | 25,5 → 20,8% | 20,7 → 18,6% | 24,5 → 21,0% | 32,4 → 27,7% |

- Queda menor nos três períodos: **sim**. Queda menor em 10 de 12 (limite 9): **sim**; as outras duas têm stop fixo de 4%, caem sempre no teto de 10% e são a mesma carteira.
- Retorno no máximo 0,25 ponto pior nos três: **não**. Em 2013–2020 ficou 0,31 abaixo. Nos 26 anos, 0,69 acima.

Pelo critério escrito, reprovado. O que se pode dizer é que ele cai menos, sempre, e que o efeito no retorno varia com o período. A calculadora de risco e os robôs do app já trabalham assim.

## 3. As mais fortes, com o filtro, todo mês: não passou
Retorno ao ano (queda máxima):

| | 2001–2012 | 2013–2020 | 2021–2026 | 26 anos |
|---|---|---|---|---|
| **10 mais fortes, com filtro** | 20,1% (32%) | 16,4% (32%) | **2,3% (35%)** | 14,6% (35%) |
| 50 iguais, com filtro | 13,0% (26%) | 8,6% (24%) | -5,8% (46%) | 7,0% (48%) |
| 10 mais fortes, sem filtro | 13,2% (67%) | 16,4% (56%) | -3,1% (55%) | 10,2% (67%) |
| 50 iguais, sem filtro | 10,1% (58%) | 9,1% (51%) | -3,2% (44%) | 6,6% (58%) |

| Critério | 2001–2012 | 2013–2020 | 2021–2026 |
|---|---|---|---|
| 1. Mais que o CDI | sim | sim | **não** |
| 2. Mais que o Ibovespa | sim | sim | **não** |
| 3. Mais que as 50 com o filtro | sim | sim | sim |
| 4. Queda menor que a do Ibovespa | sim | sim | **não** |
| 5. Sem o melhor ano, acima do CDI | sim | sim | **não** |
| 6. Mais que 95% de 1.000 sorteadas (26 anos) | 100% | | |

Escolher as mais fortes acrescentou de 7 a 8 pontos ao ano sobre as 50 nos três períodos, inclusive em 2001–2012, que ninguém tinha olhado. Desde 2021 isso não bastou: a ação média da lista
perdeu dinheiro com o CDI a 11%.

## Informado: dividendos
Estimados pela queda de abertura quando a B3 muda o número de distribuição, sem imposto. As 50 iguais ganham de 2,7 a 4,8 pontos ao ano. A carteira das mais fortes com filtro vai a 22,5%, 17,7% e 6,5% ao ano: passa do
Ibovespa em 2021–2026, e continua abaixo do CDI. As doze com risco igual vão de 7,3% para 9,0% ao ano em 26 anos, contra 12,0% do CDI. Nenhuma conclusão acima muda.

## O que fica
- O maior risco das doze não é o stop: é estar comprado em muitas ações ao mesmo tempo, que caem juntas.
- Nenhuma gestão de risco transformou regra sem vantagem em ganho. Na média, as doze renderam menos que o CDI nos três períodos, com ou sem ela.

## Reproduzir
    cd web && npx tsx ../estudo/estrategia/risco.ts <confere | sorteio | filtro | tamanho | mensal | info> <pasta>
    python3 estudo/estrategia/conferir_risco.py base.csv mercado.csv ibov.csv cdi.csv
