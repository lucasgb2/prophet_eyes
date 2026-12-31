# Conferência diária dos dados do Profit

Gravado em 29/12/2026, **antes** de existir qualquer candle de minuto gravado pela ponte (a primeira sessão gravada
será a de 30/12). Os limites abaixo são o ponto de partida; se mudarem, a mudança entra no fim deste arquivo, com data
e motivo, para não ajustar o critério ao resultado sem ninguém ver.

## O que se confere
Depois do fechamento (a partir das 18:50, horário de Brasília), todo dia útil, para cada papel que a ponte envia:

| Conferência | Compara | Fonte externa |
|---|---|---|
| `gravacao` | primeiro e último minuto gravados no dia | — |
| `profit_dia` | candles de minuto gravados × valores do dia que o próprio Profit informa (abertura, máxima, mínima, último, quantidade) | — |
| `yf_5m` | candles de 5 min montados com os minutos × candles de 5 min do yfinance | yfinance |
| `brapi_5m` | idem × candles de 5 min que a brapi já tem guardados | brapi (só o cache, sem nova consulta) |
| `yf_dia` | valores do dia do Profit × candle diário do yfinance | yfinance |
| `brapi_dia` | idem × candle diário guardado da brapi | brapi (só o cache) |

Diferença relativa = |a / b − 1|. Tick = R$ 0,01.

## Limites
**gravacao** (janela regular 10:00 a 17:55)
- ok: primeiro minuto ≤ 10:05 e último ≥ 17:50
- atenção: primeiro ≤ 11:00 e último ≥ 17:00
- ruim: pior que isso
- sem dados: dia útil depois do primeiro dia gravado, sem nenhum minuto do papel

**Preços** (máxima, mínima, fechamento, abertura): ok ≤ 0,05% · atenção ≤ 0,20% · ruim acima.
**Volume do dia** (soma dos minutos × quantidade do dia, ou quantidade do dia × volume diário da fonte): ok ≤ 2% · atenção ≤ 10% · ruim acima.

**Candles de 5 min × fonte** (só com 10 candles ou mais em comum; senão "sem dados")
- cobertura (candles da fonte que o Profit também tem): ok ≥ 95% · atenção ≥ 80% · ruim abaixo
- fechamento: ok se mediana ≤ 0,02% e p95 ≤ 0,15% · atenção se mediana ≤ 0,10% e p95 ≤ 0,50% · ruim senão
- máxima e mínima (mediana): ok ≤ 0,05% · atenção ≤ 0,20% · ruim acima
- volume (mediana de Profit ÷ fonte, só onde os dois têm volume): ok de 0,97 a 1,03 · atenção de 0,85 a 1,15 · ruim fora

Resultado de uma conferência = o pior dos seus itens. Resultado do dia de um papel = o pior das conferências que tiveram dados.
"Sem dados" numa fonte (ex.: a brapi não tem o candle daquele dia no cache) é registrado, mas não piora o dia.

## Por que alguma diferença é esperada
- O Profit só entrega o último preço; a máxima e a mínima de cada minuto vêm de amostras de cerca de 1 s e podem perder
  um negócio entre duas amostras (máxima um pouco menor e mínima um pouco maior que a da fonte).
- Se a ponte começou depois da abertura, o volume antes disso não existe; por isso `profit_dia` e `gravacao` acusam.
- O Yahoo atrasa os candles intradiários (em 29/12 os de 5 min pararam às 16:55).

## Uso nos estudos
O estudo da abertura pode usar os candles do Profit. Entram só os pregões completos (candle das 10h e os n primeiros
candles em sequência, sem buraco) e ficam de fora os dias cujo resultado foi **ruim**. Poucos pregões não provam nada:
a tela mostra quantos há.

## Aviso
Só o resultado **ruim** vai para o Telegram (atenção e sem dados ficam só na aba Estudos). Uma mensagem por rodada, com
os dias e papéis novos e só as conferências que deram ruim; o mesmo dia/papel não é avisado duas vezes.

## Mudanças nos limites
(nenhuma)
