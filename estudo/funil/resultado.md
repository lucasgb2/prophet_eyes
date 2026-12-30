# Resultado (rodado em 01/12/2026): nenhuma regra deve ir a robô

Critérios em `criterios.md`. COTAHIST 2012 a 30/11/2026; os 50 papéis mais negociados de cada dia (184 já passaram pela lista).

## Pelos critérios escritos antes, o RSI passou. O critério estava errado
A régua ("o mesmo papel, no mesmo ano, em um dia qualquer") inclui dias **anteriores** à queda que gerou o sinal, o que
só se sabe depois. Isso premia quem compra queda e pune quem compra alta. Prova: em 200 papéis de **preços aleatórios**,
onde não há o que explorar, a mesma régua deu "vantagem" de +6,97% ao RSI, +1,35% a Bollinger e -1,09% ao Donchian.

| Régua do critério | Antigo: média / vantagem | Recente: média / vantagem | Veredito do critério |
|---|---|---|---|
| Donchian 20 | +4,29% / -0,11 | -0,07% / -2,27 | reprovado |
| RSI 14 | +3,38% / +4,39 | +2,53% / +8,20 | "aprovado" (não vale) |
| Bollinger | +0,58% / -0,21 | +0,71% / +2,41 | reprovado |

## Conferência feita depois: comparar com os outros papéis no mesmo dia
Mesmo dia de compra e mesmo prazo, sem olhar para o futuro. Vantagem em pontos percentuais [intervalo de 98,3%].

| Regra | Antigo (2012-2020) | Recente (2021-2026) |
|---|---|---|
| Donchian, regra completa | +0,38 [-0,75 a +1,55] | +0,23 [-0,95 a +1,57] |
| RSI, regra completa | -4,44 [-8,41 a -1,19] | -2,63 [-6,51 a +0,60] |
| Bollinger, regra completa | -0,30 [-1,30 a +0,64] | -0,54 [-1,65 a +0,49] |

Só a entrada, com prazo fixo de 20 e de 60 pregões, dá o mesmo quadro: nenhuma vantagem acima de zero com segurança
(a maior, Donchian 60 pregões no recente: +1,03, de -0,38 a +2,60). Esta conferência não estava nos critérios; serve
para desmentir a aprovação, não para aprovar nada.

## Outros números da regra completa (recente)
| Regra | Operações | Com ganho | Mediana | Pregões comprado | Pior operação |
|---|---|---|---|---|---|
| Donchian | 983 | 38% | -3,91% | 40 | -73% |
| RSI | 349 | 69% | +8,26% | 105 | -95% |
| Bollinger | 924 | 62% | +2,87% | 40 | -91% |

Acertar muito não bastou: sem stop, poucas perdas enormes comem os ganhos.

## Para um próximo estudo
Usar a régua do mesmo dia e passar antes o teste com preços aleatórios.

## Reproduzir
    cd web && npx tsx ../estudo/funil/rodar.ts
