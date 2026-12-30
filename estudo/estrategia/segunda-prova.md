# Segunda prova: Mola e Recuo na EMA 21, de 2012 a 2021

Escrito em 30/12/2026, **antes** de baixar os arquivos de 2012 a 2021. Nada abaixo muda depois de ver um resultado.

## Por que agora
O `catalogo.md` reservava este período para estratégias aprovadas, e nenhuma foi. O usuário pediu para rodar as duas que
chegaram mais perto. A exceção muda **quem** roda, não o que é rodado nem os limites.

As duas foram escolhidas por serem as melhores de doze em 2022–2026, então aquele resultado está inflado pela escolha: a
melhor de doze sempre parece boa. O período de 2012 a 2021 não participou da escolha. Ele não é cego de todo: quem escreveu
as regras conhece a história da bolsa nesses anos, e os estudos anteriores do projeto (indicadores, funil e força relativa,
em `../registro.md`) usaram os mesmos arquivos com **outras** regras. Estas duas nunca foram vistas nele.

## O que roda
As definições que estão no app, sem mudar nenhum número, uma vez cada:
1. **Mola: falso rompimento de fundo** (`mola`, item 6 do catálogo).
2. **Recuo na EMA 21 com rompimento** (a regra do usuário, em `criterios.md`).

As outras dez não rodam nesta prova.

## Dados
- Arquivos anuais oficiais da B3 (COTAHIST) de 2012 a 2021, do primeiro pregão de 2012 ao último de **outubro de 2021**. O
  app usa dados de 22/11/2021 em diante: nenhum pregão se repete.
- O universo é o de `criterios.md`: ações e units do lote padrão, com 252 pregões ou mais, entre as 50 de maior volume
  financeiro médio de 20 dias **daquele dia**. As operações começam perto de janeiro de 2013.
- O BOVA11 vem dos mesmos arquivos.
- O ajuste é o do app: desdobramentos e grupamentos sim; dividendos e bonificações pequenas (10%, por exemplo) não. Isso vale
  para a estratégia e para a régua.

### Conferência dos dados, antes de rodar
1. Todos os anos completos: quantidade de pregões por ano e o fim de arquivo da B3.
2. Todo salto de abertura que sobrar depois do ajuste (28% ou mais de queda, 40% ou mais de alta) em papel elegível é olhado
   um a um, com o preço e o número de distribuição de antes e depois. Se for evento societário que o ajuste não reconheceu, o
   ajuste é corrigido e a correção vai para "Mudanças" de `criterios.md`. Se for mercado, fica.
3. BOVA11 sem buracos nem saltos.
4. O programa que lê estes arquivos, rodado sobre 2021–2026, tem de dar os mesmos números do app.

Essas correções são feitas sem rodar nenhuma estratégia no período.

**Resultado da conferência (30/12/2026, antes de rodar):**
1. Os dez anos vieram completos: o total de linhas bate com o rodapé de cada arquivo, e os pregões por ano são 246, 248, 248,
   246, 249, 246, 245, 248, 249 e 247. Até outubro de 2021 são 2.431.
2. A lista das 50 tem sempre 50 papéis nos 2.180 dias em que vale (de janeiro de 2013 em diante); 143 papéis passaram por ela,
   todos ação ou unit. O app reconheceu 65 desdobramentos e grupamentos, todos conferidos. Sobrou **um evento não
   reconhecido**, LAME4 em 19/07/2021 (cisão), e o ajuste foi corrigido (item 14 de `criterios.md`). Os outros saltos em papel
   da lista são de mercado: AZUL4 (12 e 16/03/2020), PRIO3 (09/03/2020), SULA11 (12/03/2020) e CMIG4 (18/05/2017).
3. Como previsto, ficam sem ajuste 51 aberturas de 7% a 23% abaixo (uma delas, 10% acima) no dia de um provento ou bonificação menor. São
   quedas falsas: pesam um pouco contra as estratégias, e também na régua.
4. O BOVA11 existe em todos os 2.431 pregões, sem salto que não seja de mercado.
5. O programa desta prova, rodado sobre o período do app (22/11/2021 a 29/12/2026), deu os mesmos números do app: Mola com 442
   operações, +0,08% por operação e vantagem de +0,33 p.p.; Recuo com 516, +0,13% e +0,25 p.p. Só a comparação do Recuo com o
   BOVA11 muda de -0,23 para -0,22 p.p., porque aqui o BOVA11 vem da B3 e no app vinha do Yahoo.

## Critérios
Os seis de `criterios.md`, com os mesmos limites: média líquida acima de zero; vantagem de 0,30 p.p. ou mais sobre comprar
todas as ações líquidas nas mesmas datas; intervalo de 95% todo acima de zero; placebo de 95%; duas metades e sem o melhor
ano; e vantagem sobre o BOVA11. Com menos de 100 operações, inconclusiva.

| Leitura | Quando | O que eu digo e faço |
|---|---|---|
| **Passou** | cumpriu os seis | confirmada em período que não participou da escolha; vale ligar robôs de teste |
| **Indício** | média líquida e vantagem acima de zero, mas não os seis | não está confirmada; a próxima prova são os robôs daqui para a frente |
| **Não passou** | qualquer outro resultado com 100 operações ou mais | encerro o assunto desta regra e não proponho variação dela |

"Indício" é a regra que o catálogo previa para uma aprovada. Aqui ela vale menos, porque as duas não foram aprovadas: por
sorte, uma em cada três ou quatro regras sem valor também teria média e vantagem acima de zero.

**Sorte:** em preços sorteados, 0,7% dos testes cumprem os seis critérios; nas duas, 1,4%.

**O que esta prova consegue ver:** espero de 900 a 1.100 operações da Mola, com margem de uns 0,25 p.p. para cada lado. Se a
vantagem verdadeira for os +0,33 de 2022–2026, a chance de passar é de cerca de metade. Não passar, sozinho, não prova que a
vantagem é zero: o que diz isso é o intervalo.

Os dois períodos juntos também são informados, sem peso na decisão, porque o primeiro está inflado pela escolha.

## Resultado (30/12/2026, 08:32, uma rodada, depois de tudo acima estar escrito)
Dados de 02/01/2012 a 29/10/2021, 143 papéis; a primeira operação saiu em janeiro de 2013. Custo de 0,2% incluído em tudo.

| | Mola | Recuo na EMA 21 com rompimento |
|---|---|---|
| Operações | 1.090 | 1.434 |
| Acerto | 33% | 35% |
| Média por operação | **-0,62%** | **-0,13%** |
| Comprar todas as ações líquidas nas mesmas datas | -0,51% | -0,17% |
| Vantagem (intervalo de 95%), p.p. | -0,11 (-0,42 a +0,17) | +0,04 (-0,26 a +0,34) |
| Placebo | 3% | 47% |
| Contra o BOVA11 nas mesmas datas, p.p. | -0,11 | +0,03 |
| Fator de lucro | 0,73 | 0,95 |
| Anos com média positiva | 0 de 9 | 3 de 9 |
| Critérios cumpridos | 0 de 6 | 1 de 6 |
| **Leitura** | **Não passou** | **Não passou** |

- **Mola:** perdeu dinheiro nos nove anos. A vantagem de +0,33 p.p. de 2022–2026 fica fora do intervalo daqui: era a sorte de
  ter sido escolhida como a melhor de doze.
- **Recuo na EMA 21 com rompimento:** rendeu o mesmo que comprar todas as ações líquidas nas mesmas datas, e as duas coisas
  perderam depois do custo. O intervalo não exclui uma vantagem pequena, mas a medida (+0,04) está longe do mínimo de 0,30.
- **Os dois períodos juntos, sem peso na decisão:** Mola com 1.532 operações, -0,42% por operação e vantagem de +0,01 p.p.;
  Recuo com 1.950, -0,06% e +0,10 p.p.
- **As quedas falsas por provento não mudam a leitura:** 3 operações da Mola e 6 do Recuo passaram por uma delas. Devolvendo a
  elas o degrau inteiro, as médias iriam a -0,59% e -0,09%.
- **Conferência:** `conferir.py` refez as duas sem nenhum código do app; operações, acerto, média, vantagem e fator de lucro
  saíram iguais.

Como escrito antes: o assunto destas duas regras está encerrado, e nenhuma variação delas é proposta.

## Depois da prova: o histórico longo no app
O usuário também pediu o diário da B3 com o histórico que eu achasse melhor, para qualquer papel. Escolha, feita antes de
ver os dados: **desde janeiro de 2012**.
- São quinze anos, com alta, duas quedas longas e a pandemia. O BOVA11 e as 50 ações líquidas existem no período inteiro.
- Mais para trás, a lista de papéis era outra e o ajuste de eventos fica menos confiável, sem trazer uma fase nova.

Com a base longa no ar, as doze estratégias da biblioteca são testadas de novo, uma vez cada, para a tabela comparar todas
no mesmo período. Esse teste mistura os dois períodos, então **não** é prova independente. São doze testes: a chance de ao
menos uma aprovação por sorte fica perto de 8%.
