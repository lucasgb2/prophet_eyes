# Segunda prova: escolher a estratégia pelo jeito do papel, de 2005 a 2011

Escrito em 31/12/2026, **antes** de baixar os arquivos de 2000 a 2011. Nada abaixo muda depois de ver um resultado.

## Por que
Em `jeito.md`, personalizar pelo jeito ganhou +0,71 p.p. por operação sobre a escolha trocada, com 6 de 6 critérios. Mas a ideia nasceu
daqueles mesmos dados, e o ganho veio todo de 2017 a 2021. Falta ver se ele aparece em pregões que o projeto nunca usou.

O usuário autorizou baixar os arquivos anuais da B3 de 2000 a 2011 e assumiu o risco, sabendo que a página dela proíbe a coleta automática.

## O que roda
A regra de `jeito.md`, **sem mudar nenhum número**: razão de variâncias de 10 pregões nos 5 anos anteriores, 750 pregões ou mais, corte
na mediana da lista das 50, Tartarugas 20 em quem continua e IFR2 em quem devolve, custo de 0,2%, a mesma régua. Uma rodada.

- **Compras de 2005 a 2011.** O jeito de 2005 é medido de 2000 a 2004.
- As operações compradas no fim de 2011 terminam em 2012, com os dados que o app já tem.

## Conferência dos dados, antes de rodar
1. Cada ano completo: o total de linhas bate com o rodapé do arquivo, e a quantidade de pregões é normal.
2. A lista tem 50 papéis em todos os dias de 2001 em diante.
3. Todo salto de abertura que sobrar depois do ajuste (28% ou mais de queda, 40% ou mais de alta) em papel da lista é olhado um a um.
   Evento societário que o ajuste não reconheceu é corrigido; movimento de mercado fica. A correção é escrita aqui antes de rodar.
4. Juntando os arquivos novos aos que o app já tem, as compras de 2017 a 2026 têm de dar de novo G perto de +0,71.

Nessa fase, nenhuma estratégia é rodada em 2005–2011 com o jeito verdadeiro.

## Critérios
Os de `jeito.md`, com os mesmos limites:
- **A. Personalizar ajuda?** G de 0,30 p.p. ou mais; intervalo de 95% acima de zero; maior que 95% dos sorteios do jeito; acima de zero nas
  compras de 2005 a 2007 e nas de 2008 a 2011; as duas diferenças acima de zero; acima de zero com a régua do próprio grupo.
- **B. A estratégia personalizada é boa?** Os cinco critérios do app nas operações da escolha certa. Só vale se A passar.

## Leitura
| Quando | O que eu digo e faço |
|---|---|
| A e B passam | confirmada em dados novos; proponho levar ao app como acompanhamento, sem dinheiro |
| Só A passa | confirmado que personalizar ajuda; a estratégia ainda não ganha, e nada vai para o app |
| A não passa e G é zero ou menor, ou o intervalo não chega a 0,30 | não confirmou; assunto encerrado |
| A não passa, G é maior que zero e o intervalo inclui 0 e 0,30 | não confirmou, mas não dá para descartar; nada vai para o app |

Em nenhum caso a regra é ajustada para tentar de novo nestes dados.

**O que ficará de fora da decisão**, só para informação: as compras de 2012 a 2016, que a primeira prova não pôde usar por falta de 5 anos
anteriores. Não são dados novos: as duas estratégias já rodaram neles, sem separar por jeito.

**Limites conhecidos:** a bolsa de 2005 a 2011 era outra (menos papéis líquidos, custo maior que 0,2% para muita gente, a crise de
2008). Se passar, mostra que o efeito existiu em duas épocas, não que existe hoje: de 2022 a 2026 ele foi zero.

## Conferência e calibragem (31/12/2026, antes de rodar com o jeito verdadeiro)
1. Os doze anos vieram completos: as linhas batem com o rodapé de cada arquivo, com 245 a 250 pregões por ano.
2. A lista tem 50 papéis em todos os dias, de 05/01/2001 em diante; 201 papéis passaram por ela até junho de 2012.
3. O ajuste reconheceu 196 eventos, quase todos grupamentos de mil ações em uma. Em 58 deles o app usa o próprio salto como proporção e
   apaga a variação daquela noite, de poucos por cento. Sobraram quatro saltos em papel da lista, com o mesmo número de distribuição antes
   e depois: CRTP5 (14/09/2001), GETI4 (06/09/2001), MNDL4 (22/07/2011) e OGXP3 (27/06/2012). Ficam como mercado; os dois de 2001 não têm
   causa confirmada e só entram na medida do jeito. **Nada foi corrigido.**
4. Juntando os arquivos novos aos do app, as compras de 2017 a 2026 dão G de +0,71, como na primeira prova.

- **Base da rodada:** 03/01/2000 a 29/06/2012, para as compras do fim de 2011 terminarem e o placebo não misturar outra época.
- **Operações:** 1.451 das Tartarugas e 4.917 do IFR2 compradas de 2005 a 2011; 1.467 ficam sem grupo, porque muitos papéis estrearam na
  bolsa entre 2004 e 2007.
- **Sorte:** G entre -0,61 e +0,64 p.p. em 95% dos sorteios; o critério 3 pede mais de +0,54. Os critérios 1 a 5 aprovam **2,7%** deles.
- **O que o teste enxerga:** um ganho verdadeiro de 0,30 p.p. seria aprovado em 20% das vezes; de 0,50, em 43%; de 0,75, em 72%; de 1,00,
  em 90%. É mais fraco que a primeira prova, porque tem menos anos.

## Resultado (31/12/2026, uma rodada)
**A passou nos seis; B não passou.** Leitura da tabela: **confirmado que personalizar ajuda; a estratégia ainda não ganha, e nada vai
para o app.**

| Compras de 2005 a 2011 | Operações | Acerto | Média | Vantagem, p.p. | Com a régua do grupo |
|---|---|---|---|---|---|
| Tartarugas em quem continua | 543 | 38% | +1,94% | +0,44 | +0,27 |
| Tartarugas em quem devolve | 548 | 36% | +0,22% | -1,01 | -0,95 |
| IFR2 em quem devolve | 1.986 | 63% | -0,20% | -0,09 | -0,18 |
| IFR2 em quem continua | 1.824 | 63% | -0,31% | -0,36 | -0,35 |

**A.** G = **+0,86 p.p.** (Tartarugas +1,45; IFR2 +0,27). Intervalo de 95% de +0,13 a +1,60; maior que 99,8% dos sorteios; +0,93 em 2005–2007
e +0,88 em 2008–2011; com a régua do grupo, +0,69.

**B.** A escolha certa tem 2.529 operações, média de +0,26% e vantagem de **+0,02 p.p.**, com intervalo de -0,25 a +0,30; placebo 30%; metades
-0,05 e +0,09; sem 2010, -0,02. Cumpre um dos cinco: rendeu o mesmo que comprar todas as ações nas mesmas datas. A escolha trocada tem
média de -0,19% e vantagem de -0,51.

**Conferência:** régua, jeito, grupos e G refeitos em Python deram os mesmos números.

**Só para informação, 2012 a 2016:** G de +1,63 p.p. (intervalo de +0,69 a +2,61), e a escolha certa cumpriria os cinco critérios (1.712 operações,
vantagem de +0,74). Não conta como prova, pelo que está escrito acima.

## O que fica das duas provas
| Compras | G, p.p. | Tartarugas | IFR2 |
|---|---|---|---|
| 2005 a 2011 (dados novos) | +0,86 | +1,45 | +0,27 |
| 2012 a 2016 (informação) | +1,63 | +3,03 | +0,23 |
| 2017 a 2021 | +1,50 | +2,84 | +0,15 |
| 2022 a 2026 | +0,005 | -0,18 | +0,19 |

- **O jeito do papel importa.** G foi positivo em 17 dos 22 anos.
- **O maior efeito é evitar o erro:** nas duas provas e em 2012–2016, seguir tendência em quem devolve ficou de 0,67 a 1,05 p.p. **abaixo** de
  comprar todas as ações. Acertar o grupo vale menos: de 0,44 a 0,56 p.p. nas duas provas.
- **De 2022 para cá o ganho é zero.** Cinco anos têm margem de uns ±0,7 p.p.: não dá para dizer se o efeito acabou ou se foi uma fase ruim.
- **Dentro de 2005–2011 ele também foi irregular**, olhado depois do resultado: sem 2008 e 2009 cai para +0,34, e em 2010–2011 foi de -0,39.
- **Todos os dados de 2000 a 2026 já foram vistos.** Qualquer variação desta ideia só pode ser provada com pregões futuros.
