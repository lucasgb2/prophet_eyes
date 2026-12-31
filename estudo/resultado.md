# Resultado (rodado em 29/11/2026): nenhum modelo aprovado

Critérios em `criterios.md`. Universo: 375 papéis, 463 mil amostras. Teste fora da amostra: 01/2016 a 11/2026 (22 semestres).
Retornos líquidos médios por operação, já com 0,2% de custo.

| | Operações | Média | Vantagem sobre qualquer dia | Intervalo de 95% | Semestres a favor | Desde 2024 | Contra o mesmo dia |
|---|---|---|---|---|---|---|---|
| Qualquer dia | | +0,06% | | | | | |
| Melhor indicador do app (quase sempre Donchian) | 25.510 | +0,19% | +0,13 | -0,22 a +0,47 | 13 de 22 | -0,08 | +0,03 |
| Regressão logística (principal) | 18.186 | +0,10% | +0,04 | -0,77 a +0,78 | 10 de 22 | -0,41 | +0,07 |
| Árvores (secundário) | 10.651 | +0,55% | +0,48 | -0,44 a +1,37 | 13 de 22 | -0,50 | +0,01 |

Vantagens em pontos percentuais. "Contra o mesmo dia": operação escolhida menos a média de todos os papéis no mesmo pregão.

- Logística: passa só no critério 1. Árvores: passam nos critérios 1, 2 e 4; falham nos 3, 5 e 6.
- Vale só para esta saída (stop 2 ATR, alvo 3 ATR, 10 pregões), no diário.

## Reproduzir
    cd web && npx tsx ../estudo/exportar.ts /caminho/diario.csv
    pip install numpy pandas scikit-learn     # num ambiente virtual
    python ../estudo/treinar.py /caminho/diario.csv
