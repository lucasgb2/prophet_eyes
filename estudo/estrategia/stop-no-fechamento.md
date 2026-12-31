# Stop no fechamento: tocar o stop e vender só no fim do dia

Escrito em 31/12/2026, **antes** de rodar em 2001–2012. Nada abaixo muda depois de ver o resultado.

## De onde veio
A revisão (`revisao.md`, conferência 6) mediu a vantagem das doze em preços sorteados, onde ela tem de ser zero, e achou -0,10 a -0,12 p.p. nas de stop curto. A causa não é a
régua: no dia em que a mínima toca o stop, o preço costuma terminar **acima** dele. Trocando só o preço dessa venda pelo do fechamento, a vantagem nos sorteios volta a ficar perto de
zero.

**O que já se viu, então não vale como prova:** em 2013–2026, com preços reais, do stop ao fechamento o papel recuperou de 0,1% a 1,0% em onze das doze (na Compressão, caiu
0,4%), e a média por operação melhoraria de 0,01 a 0,27 p.p. nas doze, 0,11 na média delas. Em 2001–2012 isso nunca foi medido.

## A regra
No dia em que a mínima toca o stop, a venda sai **no fechamento daquele dia**, e não no preço do stop. Vale também para o dia da compra e para abertura já abaixo do stop. Se o alvo for
passado no mesmo dia, conta o stop, como hoje. O resto não muda: mesmos sinais, compras, stops, alvos, prazos e dias de saída. As operações são as mesmas, uma a uma; só muda o preço de venda das que
param no stop.

**Por que poderia funcionar:** a mínima do dia é um extremo, muitas vezes feito por poucas ordens, e parte dele se desfaz. **O risco:** num dia de pânico o fechamento é bem pior que o stop, e a perda de uma
operação deixa de ter um tamanho combinado.

## Passa se, nas compras de 2001 a 2012
1. a média por operação melhora 0,05 p.p. ou mais, na média das doze;
2. o intervalo de 99% dessa melhora fica acima de zero (meses reamostrados, as doze juntas);
3. a melhora é positiva em nove das doze ou mais;
4. a queda máxima das carteiras de `risco.md` (10 vagas de 10%), na média das doze, não aumenta mais que 1/20;
5. a perda média do 1% de operações piores, na média das doze, não aumenta mais que 1/4.

| Resultado | O que faço |
|---|---|
| Passa nos cinco | entra no app como **opção** do stop, no teste, no robô e no aviso. As estratégias prontas não mudam sozinhas |
| Passa nos três primeiros e falha em 4 ou 5 | fica escrito: rende mais e arrisca mais. Não entra |
| Qualquer outro | era do período; assunto encerrado |

Mesmo passando, isso não aprova estratégia nenhuma: a melhora esperada é menor que a vantagem mínima de 0,30 p.p.

---

## Resultado (31/12/2026, uma rodada, `risco.ts stop`)
**Passou nos cinco.**

| Critério | Medido | |
|---|---|---|
| 1. média melhora 0,05 p.p. ou mais | +0,109 p.p. por operação | sim |
| 2. intervalo de 99% acima de zero | de +0,067 a +0,153 | sim |
| 3. melhora em nove das doze ou mais | doze de doze | sim |
| 4. queda máxima das carteiras não passa de 1,05 vez | de 37,8% para 36,5% (0,97 vez) | sim |
| 5. perda no 1% pior não passa de 1,25 vez | de -17,6% para -19,0% (1,08 vez) | sim |

| 2001–2012 | Operações | Param no stop | Média no toque | Média no fechamento | Melhora |
|---|---|---|---|---|---|
| Cruzamento 9/21 | 3.264 | 9% | +1,73% | +1,76% | +0,03 |
| Setup 9.1 | 8.477 | 13% | +0,02% | +0,07% | +0,05 |
| Ponto contínuo | 3.488 | 61% | +0,66% | +0,80% | +0,15 |
| IFR2 | 8.375 | 7% | -0,22% | -0,17% | +0,05 |
| Tartarugas 20 | 2.487 | 35% | +2,07% | +2,19% | +0,12 |
| Mola | 1.199 | 61% | -0,33% | -0,19% | +0,14 |
| Compressão e estouro | 293 | 33% | +3,02% | +3,05% | +0,03 |
| Choque de notícia | 409 | 65% | +0,35% | +0,59% | +0,24 |
| Recuo sem vendedores | 741 | 47% | +0,57% | +0,71% | +0,14 |
| Força em dia ruim | 792 | 31% | +0,31% | +0,44% | +0,13 |
| Recuo na tendência | 2.317 | 63% | +0,22% | +0,35% | +0,13 |
| Estratégia 2 | 7.113 | 64% | +0,05% | +0,15% | +0,10 |

- O retorno por ano das carteiras sobe nas doze (de +0,1 a +2,2 pontos).
- Nos períodos já vistos a melhora continua, menor: +0,095 em 2013–2020 (11 de 12) e +0,079 em 2021–2026 (10 de 12; ali o intervalo de 99% passa pelo zero, de -0,009 a +0,169).
- `conferir_risco.py stop`, escrito à parte, chega às mesmas médias nas doze e nos três períodos.
- **O preço da melhora:** a perda de cada operação deixa de ter tamanho combinado. Onde o stop é curto, o 1% pior piora mais: Recuo de -8,5% para -11,6%, Estratégia 2 de -7,2% para -11,4%.
- **O que não muda:** nenhuma estratégia passa a ser aprovada por isso, porque a melhora é menor que a vantagem mínima de 0,30 p.p.

**Entrou no app como opção do stop** (`exit.stopAt: 'close'`; critérios, item 24). As prontas continuam como estavam.

### Conferência da opção no app (escrito antes de rodar)
As doze com a opção ligada passam uma vez pelo teste do app em 2001–2026, só para conferir que a opção dá os números acima e para informar. Como a ideia nasceu de ver 2013–2026, **um "aprovada" nessa
rodada não vale como prova**: vai para o registro como informação.

**Rodada (31/12/2026):** em 2001–2012 o app dá as mesmas operações e médias da tabela acima, nas doze. Em 2001–2026, **nenhuma aprovada**:

| 2001–2026 | Operações | Média no toque | Média no fechamento | Vantagem no toque | Vantagem no fechamento (IC 95%) | Critérios |
|---|---|---|---|---|---|---|
| Cruzamento 9/21 | 6.900 | +1,14% | +1,20% | -0,00 | +0,06 (-0,23 a +0,36) | 2 de 5 |
| Setup 9.1 | 17.395 | -0,04% | +0,01% | -0,05 | +0,00 (-0,08 a +0,08) | 1 de 5 |
| Ponto contínuo | 7.142 | +0,33% | +0,45% | -0,10 | +0,02 (-0,19 a +0,23) | 1 de 5 |
| IFR2 | 17.316 | -0,19% | -0,15% | -0,09 | -0,05 (-0,12 a +0,02) | 0 de 5 |
| Tartarugas 20 | 5.385 | +1,20% | +1,35% | -0,01 | +0,14 (-0,16 a +0,44) | 1 de 5 |
| Mola | 2.839 | -0,37% | -0,27% | -0,05 | +0,06 (-0,11 a +0,23) | 1 de 5 |
| Compressão e estouro | 443 | +3,91% | +3,91% | +1,48 | +1,48 (+0,24 a +2,84) | 4 de 5 |
| Choque de notícia | 703 | +0,32% | +0,53% | -0,29 | -0,08 (-0,94 a +0,77) | 1 de 5 |
| Recuo sem vendedores | 1.496 | +0,17% | +0,30% | -0,10 | +0,03 (-0,28 a +0,34) | 1 de 5 |
| Força em dia ruim | 1.427 | -0,06% | +0,06% | -0,22 | -0,10 (-0,57 a +0,40) | 1 de 5 |
| Recuo na tendência | 4.427 | +0,10% | +0,22% | +0,03 | +0,15 (-0,02 a +0,33) | 2 de 5 |
| Estratégia 2 | 14.416 | -0,07% | +0,04% | -0,02 | +0,08 (-0,00 a +0,18) | 2 de 5 |
