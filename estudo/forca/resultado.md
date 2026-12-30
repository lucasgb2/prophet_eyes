# Resultado (rodado em 01/12/2026): força relativa reprovada

Critérios em `criterios.md`. Dados até 30/11/2026. Retorno ao ano, já com custo, sem impostos.

| Período | Força relativa | 50 em partes iguais | Ibovespa | CDI | Pior queda (regra / Ibovespa) |
|---|---|---|---|---|---|
| 2013-2020 | 15,4% | 11,9% | 9,1% | 8,9% | -46% / -37% |
| 2021-2026 | 4,9% | 2,3% | 7,0% | 11,4% | -38% / -22% |

| Critério | Resultado |
|---|---|
| Mais que o CDI nos dois períodos | **falha** |
| Mais que o Ibovespa nos dois períodos | **falha** |
| Mais que os 50 em partes iguais nos dois períodos | passa |
| Preços aleatórios entre -2 e +2 pontos ao ano | passa (-0,7) |
| À frente das partes iguais sem o melhor ano | **falha** (2021-2026 sem 2024: -3,6 pontos) |

Informado: vantagem mensal sobre as partes iguais de +0,34 (2013-2020) e +0,18 ponto (2021-2026), com intervalos de
95% que incluem zero. Superou 88% e 80% de 1.000 carteiras sorteadas.

## Reproduzir
    cd web && npx tsx ../estudo/forca/rodar.ts ibov.json
