# Estudo: funil de regras no diário (quais robôs merecem ir à prova)

Escrito em 01/12/2026, **antes** de rodar. Os critérios não mudam depois de ver o resultado.

## Dados
- COTAHIST (B3), diário, 2012 até hoje, inclusive papéis que pararam de negociar.
- Ações e units do lote padrão (finais 3, 4, 5, 6 e 11), com o mesmo ajuste do estudo anterior.
- Papel elegível no dia: 252 pregões ou mais e entre os **50 de maior volume financeiro médio** em 20 dias
  (a lista é a daquele dia, não a de hoje).

## Regras testadas (só estas três, como o robô do app as executa)
1. Canal de Donchian 20 (tendência).
2. RSI 14 (volta depois da queda).
3. Bandas de Bollinger (volta depois da queda).

Sinal de compra no fechamento: compra na abertura seguinte. Sai na abertura seguinte ao sinal de venda.
Sem stop e sem alvo. Uma posição por papel e regra. Papel que some (ou fim dos dados): sai no último fechamento.
Custo + deslizamento: 0,2% por operação (ida e volta).

## Períodos (pela data da compra)
- Antigo: 2012 a 2020. Recente: 2021 em diante.

## Régua: entrar em um dia qualquer
Para cada operação: média do mesmo papel, no mesmo ano, comprando em cada dia elegível e segurando o mesmo
número de pregões, com o mesmo custo. **Vantagem** = retorno da operação - essa média.

## Para ir a robô, a regra precisa passar em TODOS
1. Pelo menos 100 operações em cada período.
2. Retorno líquido médio maior que zero nos dois períodos.
3. Vantagem média de pelo menos 0,30 ponto percentual nos dois períodos.
4. No recente, intervalo da vantagem (reamostrando meses de compra) todo acima de zero. Como são três regras,
   o intervalo usado é o de 98,3%.
5. No recente, vantagem positiva em mais da metade dos papéis com 5 operações ou mais.
6. No recente, vantagem positiva mesmo tirando o melhor ano.

## Ressalva sabida antes de rodar
O estudo anterior já olhou estes anos (com outra saída) e o Donchian apareceu como o melhor indicador do app.
Então o período recente não é inteiramente novo: a prova limpa continua sendo o robô, daqui para a frente.
