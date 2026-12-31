# Escolher a estratégia pelo jeito do papel

Escrito em 31/12/2026, **antes** de rodar. Nada abaixo muda depois de ver o resultado.

## A pergunta
O usuário perguntou se uma estratégia boa para a Petrobras pode não ser boa para a Vale, e se o caminho não seria personalizar
por papel. Escolher pelo lucro passado já foi testado e é sorte (`papeis.md`). Aqui a escolha é pelo **jeito** do papel: se ele costuma
continuar os movimentos ou devolvê-los. Quem continua recebe uma estratégia de tendência; quem devolve, uma de retorno.

O que se testa é o **método de personalizar**, somando todos os papéis. Um papel sozinho tem poucas operações para provar uma regra.

## O que já foi visto
A ideia nasceu destes mesmos dados: em 31/12/2026 mediu-se que o jeito dura entre as duas metades de 2012 a 2026 (correlação de postos
de 0,36, com acaso de ±0,19), que PETR4 continua e que VALE3 devolve. Os resultados gerais das duas estratégias também são conhecidos.
Não se viu nenhum resultado delas separado por jeito. Por isso **passar aqui é um bom sinal, não a prova final**, que só pode vir de
pregões depois de hoje.

## Dados
Os do teste do app: diário oficial da B3, ações e units, de 02/01/2012 a 29/12/2026; em cada dia, as 50 de maior volume financeiro médio
de 20 dias; custo de 0,2% por operação; mesmo motor.

## Definição
1. **O jeito.** No começo de cada ano, de 2017 a 2026, com os fechamentos dos **5 anos anteriores**: variância dos retornos de 10
   pregões dividida por 10 vezes a variância dos retornos de 1 pregão. Acima de 1, o papel tende a continuar; abaixo, a devolver. Só
   entra quem tem 750 pregões ou mais nesses 5 anos.
2. **Os grupos.** O corte é a mediana dos papéis da lista das 50 no último pregão antes do ano. Acima dela, **continua**; igual ou abaixo,
   **devolve**. O grupo vale para as compras do ano inteiro.
3. **As estratégias**, as do catálogo, sem mudar nenhum número. As duas têm stop em vezes o ATR, isto é, conforme a oscilação do papel:
   - tendência: **Tartarugas 20** (`tartarugas-20`), stop de 2 vezes o ATR 20;
   - retorno: **IFR2** (`ifr2`), stop de 3 vezes o ATR 14.
4. **As operações** são as do teste do app, com cada uma no grupo que o papel tinha no ano da compra.
5. **A vantagem** de cada operação é sobre comprar todas as ações líquidas nas mesmas datas, a régua do app.

**O ganho de personalizar (G)** é a média de duas diferenças, em pontos percentuais por operação:
- Tartarugas em quem continua menos Tartarugas em quem devolve;
- IFR2 em quem devolve menos IFR2 em quem continua.

É a escolha certa contra a escolha trocada. O que cada estratégia tem de bom ou ruim em geral se cancela.

## Critérios
**A. Personalizar ajuda?** Precisa cumprir os seis:
1. G de 0,30 p.p. ou mais;
2. intervalo de 95% de G todo acima de zero (meses de compra reamostrados, 5.000 vezes);
3. G maior que o de 95% dos sorteios do jeito (abaixo);
4. G acima de zero nas compras de 2017 a 2021 e nas de 2022 a 2026;
5. as duas diferenças acima de zero;
6. G acima de zero também com a régua do próprio grupo (comprar todas as ações do mesmo grupo nas mesmas datas): senão o ganho seria de um
   grupo ter subido mais, e não de a estratégia combinar com ele.

**B. A estratégia personalizada é boa?** Só vale se A passar. As operações da escolha certa, juntas, precisam cumprir os cinco critérios
do app: média líquida acima de zero, vantagem de 0,30 p.p. ou mais, intervalo de 95% acima de zero, placebo de 95% e vantagem nas duas
metades e sem o melhor ano.

**O sorteio do jeito.** Os retornos diários de cada papel são embaralhados, o jeito é medido neles e os grupos são refeitos, com as
operações verdadeiras. Isso dá grupos que duram de um ano para o outro como os de verdade, mas que não dizem nada sobre o papel.

## Leitura
| Quando | O que eu digo e faço |
|---|---|
| A e B passam | bom sinal; a regra é registrada e acompanhada daqui para a frente antes de virar função do app |
| Só A passa | personalizar melhora, mas a estratégia ainda não ganha; nada vai para o app |
| A não passa e o intervalo de G não chega a 0,30 | personalizar assim não ajuda; assunto encerrado |
| A não passa e o intervalo de G inclui 0 e 0,30 | não dá para saber com estes dados; não é prova de que ajuda nem de que não ajuda |

Se não passar, não troco a medida, o prazo de 10 pregões, o corte, os 5 anos nem as estratégias para tentar de novo nestes dados.

## Ordem de execução
1. **Conferir:** Tartarugas e IFR2 na base inteira têm de dar os números do app (2.897 e 8.780 operações; vantagens de -0,12 e +0,07 p.p.).
2. **Calibrar**, só com o jeito sorteado: a largura do acaso, a taxa de aprovação por sorte e que tamanho de ganho o teste enxerga.
3. **Rodar uma vez** com o jeito verdadeiro.

Só para informação, sem peso: quanto o grupo dura de um ano para o outro, cada estratégia em todos os papéis e os grupos de PETR4 e VALE3.

## Calibragem (31/12/2026, antes de rodar com o jeito verdadeiro)
- **Conferência:** Tartarugas com 2.897 operações e IFR2 com 8.780, vantagens de -0,12 e +0,07 p.p., iguais às do app. De 2017 em
  diante são 8.542 operações; 851 delas ficam sem grupo, por falta de histórico do papel.
- **Sorte:** em 1.000 sorteios do jeito, G fica entre -0,48 e +0,49 p.p. em 95% das vezes. O critério 3 pede mais de +0,41. Os critérios
  1 a 5 aprovam **0,9%** dos sorteios.
- **O que o teste enxerga:** um ganho verdadeiro de 0,30 p.p. seria aprovado em 26% das vezes; de 0,50, em 53%; de 0,75, em 84%; de
  1,00, em 97%. Um ganho pequeno pode existir e não aparecer aqui.

## Resultado (31/12/2026, uma rodada, `jeito.ts`)
**A passou nos seis; B não passou.** Leitura da tabela: personalizar melhora, mas a estratégia ainda não ganha. Nada vai para o app.

| Compras de 2017 a 2026 | Operações | Acerto | Média | Vantagem, p.p. | Com a régua do grupo |
|---|---|---|---|---|---|
| Tartarugas em quem continua | 990 | 34% | +0,85% | +0,56 | +0,26 |
| Tartarugas em quem devolve | 923 | 36% | +0,01% | -0,67 | -0,44 |
| IFR2 em quem devolve | 2.815 | 66% | -0,07% | +0,12 | +0,11 |
| IFR2 em quem continua | 2.963 | 63% | -0,25% | -0,05 | -0,05 |

**A.** G = **+0,71 p.p.** (Tartarugas +1,24; IFR2 +0,17). Intervalo de 95% de +0,18 a +1,26; maior que 99,7% dos sorteios; +1,50 em
2017–2021 e **+0,005 em 2022–2026**; com a régua do grupo, +0,43.

**B.** A escolha certa tem 3.805 operações, média de +0,17% e vantagem de +0,24 p.p. (precisava de 0,30), com intervalo de -0,02 a +0,49.
Placebo 97%; metades +0,44 e +0,03; sem 2020, +0,15. Cumpre três dos cinco. A escolha trocada tem média de -0,19% e vantagem de -0,20.

**Conferência:** régua, jeito, grupos e G refeitos em Python, sem usar o programa, deram os mesmos números.

**Pontos fracos, olhados depois do resultado:**
- **O ganho parou.** Ele vem todo de 2017 a 2021. De 2022 em diante, a parte das Tartarugas é de -0,18 p.p. e a do IFR2, de +0,19. O critério
  4 passou por um triz: zero não é ganho.
- **2020 pesa muito:** sem ele, G cai de +0,71 para +0,45.
- **Poucas operações fazem o resultado:** nas Tartarugas em quem continua, dez operações somam mais vantagem que as 990 juntas. É comum em
  estratégia de tendência, e deixa a média instável.
- **A ideia nasceu destes dados** (ver "O que já foi visto").

O grupo se repete de um ano para o outro em 84% das vezes, em parte porque as janelas de 5 anos se sobrepõem. PETR4 foi "continua" de 2017
a 2025 e "devolve" em 2026; VALE3 foi "devolve" de 2019 a 2025 e "continua" em 2017, 2018 e 2026.

**O que confirmaria:** a mesma definição em pregões que o projeto nunca viu. Um ano novo não basta: pela largura do acaso em dez anos,
daria uns ±1,5 p.p. Os arquivos da B3 anteriores a 2012 nunca foram usados aqui.
