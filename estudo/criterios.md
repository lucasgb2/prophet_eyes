# Estudo: indicador estatístico para ações da B3

Escrito **antes** de treinar qualquer modelo. Os critérios não mudam depois de ver o resultado.

## Dados
- COTAHIST (B3), diário, 2012 até hoje, inclusive papéis que pararam de negociar.
- Só ações e units do lote padrão (CODBDI 02, finais 3, 4, 5, 6 e 11). Sem BDRs, ETFs e FIIs.
- Ajuste: quando a B3 muda o número de distribuição (provento ou evento), o passado é multiplicado por
  abertura / fechamento anterior. É uma aproximação: apaga também o movimento de mercado daquela noite.
- Entra no dia: papel com 252 pregões ou mais e média financeira de 20 dias de R$ 5 milhões ou mais.

## A operação medida
- Sinal no fechamento, compra na abertura seguinte.
- Stop = entrada - 2 ATR(14). Alvo = entrada + 3 ATR(14). Prazo máximo: 10 pregões.
- Stop e alvo no mesmo dia: vale o stop. Abertura além do nível: vale a abertura.
- Custo + deslizamento: 0,2% por operação (ida e volta).

## Modelos
- **Principal:** regressão logística. Alvo: chance de bater o alvo antes do stop e do prazo.
- Secundário: árvores com reforço (gradient boosting), parâmetros fixos, sem busca.
- Sinal de compra: nota acima do percentil 95 das notas do próprio treino.

## Medição (sempre para a frente)
- Treino com tudo o que veio antes (mínimo 3 anos), 10 pregões de folga, teste no semestre seguinte.

## Réguas
1. Comprar qualquer papel do universo em qualquer dia, com a mesma saída.
2. O melhor indicador atual do app, escolhido em cada semestre só pelo treino.

## Para virar indicador, precisa passar em TODOS
1. Retorno líquido médio por operação maior que zero.
2. Vantagem sobre a régua 1 de pelo menos 0,30 ponto percentual por operação.
3. Vantagem sobre a régua 1 em pelo menos 65% dos semestres.
4. Retorno médio maior que o da régua 2.
5. Intervalo de 95% da vantagem (reamostrando meses inteiros) todo acima de zero.
6. Vantagem positiva também de 2024 em diante.
