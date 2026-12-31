# Terceira prova: as doze de 2001 a 2012, e a compra no leilão de fechamento

Escrito em 31/12/2026, **antes** de rodar. Nada abaixo muda depois de ver um resultado.

## Por que
Nenhuma das doze foi aprovada de 2013 a 2026, já com os erros da revisão corrigidos (`criterios.md`, itens 18 a 21). Duas dúvidas ficaram:
1. **Compressão e estouro** cumpre quatro dos cinco critérios e falha por um triz no intervalo (-0,06 a +5,77 p.p.). É a melhor de doze, com só
   149 operações: pode ser uma estratégia boa reprovada por falta de dados, ou a sorte de quem é escolhida depois.
2. **A noite entre o sinal e a compra.** Em cinco estratégias o papel subiu de 0,09% a 0,23% entre o fechamento do sinal e a abertura em que o
   app compra. Se isso é regular, comprar no leilão de fechamento do dia do sinal rende mais. Foi visto em 2013–2026, então não se prova ali.

As duas se resolvem em pregões que ninguém olhou.

## Dados
- Arquivos anuais da B3 de 2000 a 2011, já baixados para `jeito-segunda-prova.md`, juntos com os do app, de 2012 em diante, numa série só.
- **Compras de 02/01/2001 a 28/12/2012.** Em 2012 o app também nunca operou, porque um papel espera 252 pregões para entrar na lista.
- Tartarugas e IFR2 já rodaram em 2005–2011 (`jeito-segunda-prova.md`). Para as outras dez, os doze anos são novos.
- "Força em dia ruim" olha o BOVA11, que só existe desde o fim de 2008. Aqui vale a variação do Ibovespa (Yahoo): na parte em que os dois
  existem, a correlação das variações do dia é de 0,985.
- Preços sem dividendos, como no app. Custo de 0,2% por operação, que para muita gente era maior naquela época.

## Parte A: as doze, uma rodada cada
Os cinco critérios do app, com os mesmos limites. Com doze testes, a sorte daria 0,1 aprovação.

| Resultado de 2001 a 2012 | Leitura |
|---|---|
| Compressão passa nos cinco | confirmada em dados novos |
| Compressão não passa nos cinco, mas tem média acima de zero, vantagem de 0,30 p.p. ou mais **e** a base inteira (2001 a 2026) passa nos cinco com o intervalo de 99,6% (doze comparações) | confirmada com ressalva: poucas operações |
| Compressão com vantagem de zero ou menos | era sorte; assunto encerrado |
| Compressão em qualquer outro caso | não confirmou nem descartou; nada muda no app |
| Outra passa nos cinco | funcionou em 2001–2012 e não funciona desde 2013: não é aprovada |

Para todas, a base inteira também é informada, com intervalo de 95% e de 99,6%: são 26 anos, o dobro de operações, e um efeito pequeno demais
para 14 anos pode aparecer ali. Passar só na base inteira, sem passar em 2001–2012, **não** aprova ninguém: metade dela já foi vista.

## Parte B: comprar no leilão de fechamento
A mesma estratégia, com a compra no fechamento do dia do sinal em vez da abertura seguinte. O resto não muda: mesmos sinais, stop e alvo
calculados do preço de compra, saídas de sempre a partir do pregão seguinte.

**Passa se, em 2001–2012:** a média por operação melhora 0,05 p.p. ou mais na média das doze; o intervalo de 99% dessa melhora (meses
reamostrados, as doze juntas) fica acima de zero; e a melhora é positiva em nove das doze ou mais.

Se passar, a ressalva que fica: o sinal só é certo depois do leilão. Quem compra no leilão decide uns minutos antes, com um preço que ainda pode
mudar. Os candles de 5 minutos guardados pelo app dizem com que frequência o sinal muda nesses minutos.

## Conferência dos dados, antes de rodar
1. Cada ano completo, pelo rodapé do arquivo.
2. 50 papéis na lista em todos os dias desde 05/01/2001.
3. A regra das bonificações, feita com 2012–2026, contra o Yahoo em 2000–2011.
4. A série junta dá, de 2013 em diante, os números que o app dá sozinho.

---

# Resultado (31/12/2026, uma rodada)
**A: nenhuma das doze passou em 2001–2012. B: comprar no leilão de fechamento também não passou. Nada muda no app.**

## Conferência dos dados
Os doze arquivos batem com o rodapé; 50 papéis na lista em todos os pregões desde 05/01/2001; a regra das bonificações errou 1,6% no preço antigo contra
13,7% sem ela, nos 17 eventos de 2000 a 2011 que dá para comparar com o Yahoo. A série junta dá, de 2013 em diante, as mesmas operações do app: de 99,4% a
100% iguais em cada estratégia. As poucas diferenças são médias que agora começam antes de 2012. `conferir.py`, sem código do app, dá os mesmos números na
base inteira, nas doze.

## A. As doze em 2001–2012
| Estratégia | Operações | Acerto | Média | CDI | Vantagem (95%), p.p. | Placebo | Fator de lucro | Metades | Critérios |
|---|---|---|---|---|---|---|---|---|---|
| Cruzamento 9 × 21 | 3.264 | 34% | +1,73% | +1,32% | +0,05 (-0,31 a +0,45) | 50% | 1,51 | +0,38 e -0,28 | 1 de 5 |
| Setup 9.1 | 8.477 | 34% | +0,02% | +0,35% | -0,04 (-0,16 a +0,07) | 3% | 1,01 | -0,04 e -0,04 | 1 de 5 |
| Ponto Contínuo | 3.488 | 39% | +0,66% | +0,83% | -0,14 (-0,46 a +0,16) | 50% | 1,17 | -0,04 e -0,24 | 1 de 5 |
| IFR2 * | 8.375 | 62% | -0,22% | +0,15% | -0,22 (-0,33 a -0,12) | 0% | 0,86 | -0,28 e -0,16 | 0 de 5 |
| Tartarugas 20 * | 2.487 | 39% | +2,07% | +1,39% | +0,14 (-0,35 a +0,62) | 100% | 1,57 | +0,67 e -0,39 | 2 de 5 |
| Mola | 1.199 | 36% | -0,33% | +0,26% | -0,14 (-0,39 a +0,09) | 27% | 0,87 | -0,30 e +0,01 | 0 de 5 |
| **Compressão e estouro** | 293 | 53% | +3,02% | +1,26% | **+0,89 (-0,31 a +2,21)** | 77% | 1,75 | +1,06 e +0,72 | 3 de 5 |
| Choque de notícia | 409 | 32% | +0,35% | +1,19% | -0,49 (-1,52 a +0,60) | 37% | 1,08 | -0,39 e -0,58 | 1 de 5 |
| Recuo sem vendedores | 741 | 46% | +0,57% | +0,52% | -0,06 (-0,48 a +0,36) | 87% | 1,19 | -0,14 e +0,01 | 1 de 5 |
| Força em dia ruim | 792 | 48% | +0,31% | +0,46% | -0,07 (-0,75 a +0,64) | 83% | 1,10 | +0,14 e -0,29 | 1 de 5 |
| Recuo na EMA 21 (do usuário) | 2.317 | 37% | +0,22% | +0,37% | -0,05 (-0,29 a +0,20) | 93% | 1,08 | -0,02 e -0,07 | 1 de 5 |
| Estratégia 2 (do usuário) | 7.113 | 35% | +0,05% | +0,32% | +0,06 (-0,07 a +0,19) | 93% | 1,02 | -0,05 e +0,17 | 1 de 5 |

\* já tinha rodado em 2005–2011.

**Base inteira (2001 a 2026):** Compressão, 443 operações, +3,91% por operação contra +1,09% do CDI, vantagem de +1,48 p.p. (95%: +0,24 a +2,83; 99,6%: -0,36 a
+3,58), placebo 83%, metades +1,12 e +1,85, sem o melhor ano +1,00. São 4 de 5 critérios. Nas outras onze a vantagem fica entre -0,29 e +0,03, e a do IFR2 é
negativa com o intervalo todo abaixo de zero (95%: -0,16 a -0,02).

**Leitura da tabela: não confirmou nem descartou a Compressão.** Ela é a única das doze com vantagem positiva nas duas épocas e a única que ganhou do CDI nas
duas, mas repetiu só um terço do que mostrava (+0,89 contra +2,77) e, contando que é a melhor de doze, a sorte ainda explica. Para as outras, 26 anos e milhares
de operações dizem que a regra não acrescenta nada a comprar todas as ações líquidas nas mesmas datas.

## B. Comprar no leilão de fechamento
| | Compras de 2001 a 2012 | Limite |
|---|---|---|
| Melhora média das doze | +0,058 p.p. por operação | 0,05: passa |
| Intervalo de 99% | -0,018 a +0,133 | acima de zero: **não passa** |
| Estratégias que melhoram | 6 de 12 | 9: **não passa** |

O ganho das cinco estratégias que motivaram o teste não se repetiu: em quatro delas (Setup 9.1, Ponto Contínuo, Tartarugas e Estratégia 2) comprar no fechamento foi **pior** em
2001–2012. Era acaso do período. O app continua comprando na abertura seguinte.

## Limites
Os preços não têm dividendos, e o custo de 0,2% é otimista para 2001–2004. Em "Força em dia ruim" o mercado é o Ibovespa, não o BOVA11.

## Reproduzir
    cd web && npx tsx ../estudo/estrategia/prova3.ts <lista | junta | doze | fechamento> <pasta> [novo | tudo]
