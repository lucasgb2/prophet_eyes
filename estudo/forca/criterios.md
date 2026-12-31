# Estudo: força relativa (momentum) na B3

Escrito em 01/12/2026, **antes** de rodar. Os critérios não mudam depois de ver o resultado.

## Regra (uma só versão; não se testam variações para escolher)
- No último pregão do mês: universo = os 50 papéis de maior volume financeiro médio em 20 dias (daquele dia), com
  252 pregões ou mais.
- Nota = preço no fim do mês anterior / preço 12 meses antes do mês atual - 1 (12 meses sem contar o último).
- Carteira = os 10 de maior nota, mesmo valor em cada. Troca na abertura do pregão seguinte; vale até a próxima troca.
- Sem stop. Custo + deslizamento de 0,1% sobre cada valor comprado ou vendido (0,2% por ida e volta). Sem impostos.
- Papel que para de negociar: sai pelo último fechamento.

## Dados
COTAHIST 2012 até hoje, ações e units do lote padrão, com o ajuste aproximado dos estudos anteriores.
CDI: Banco Central (série 12). Ibovespa: Yahoo (^BVSP).

## Períodos
Antigo: 2013 a 2020. Recente: 2021 em diante.

## Para ser aprovada, precisa passar em TODOS
1. Retorno anual maior que o do CDI nos dois períodos.
2. Retorno anual maior que o do Ibovespa nos dois períodos.
3. Retorno anual maior que o dos 50 em partes iguais (mesmo custo) nos dois períodos.
4. Teste em preços aleatórios (20 mercados inventados): vantagem média sobre as partes iguais entre -2 e +2
   pontos ao ano. Se sair fora disso, o programa está errado e nada vale.
5. Sem o melhor ano (o de maior vantagem), continua à frente das partes iguais nos dois períodos.

## Informado, sem valer para aprovar
Pior queda, ano a ano, intervalo de 95% da vantagem mensal e posição entre 1.000 carteiras de 10 papéis sorteados.
