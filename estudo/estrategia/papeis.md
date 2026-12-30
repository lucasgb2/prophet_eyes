# Algum papel "se deu bem" com alguma estratégia?

Escrito em 30/12/2026, **antes** de olhar os resultados por papel. O usuário perguntou se, no meio de todos os papéis,
nenhum foi bem. A resposta fácil é escolher os melhores da lista, mas com mais de cem papéis e doze estratégias sempre há
alguns bons por sorte. O que interessa é se eles são mais do que a sorte dá e se continuam bons depois.

## Dados
Os mesmos dos testes das ações líquidas da B3 no diário (115 papéis, até 29/12/2026) e as doze estratégias da biblioteca:
as dez do `catalogo.md`, a regra do usuário e a "Estratégia 2" dele (fechamento acima da EMA 21, stop 4%, alvo 8%). As
operações, o custo (0,2%) e a vantagem (sobre comprar todas as ações líquidas nas mesmas datas) são os do teste do app.

## Definição
Um par é uma estratégia em um papel, com **10 operações ou mais**. Um par **foi bem** se a média por operação é maior que
zero **e** a vantagem média é de 0,30 ponto percentual ou mais, os mesmos limites do teste.

## Provas
1. **É mais do que a sorte dá?** Em cada estratégia, os papéis são sorteados de novo entre as operações (cada papel
   continua com a mesma quantidade), 2.000 vezes. Conta quantos pares "foram bem" em cada sorteio. Passa se a contagem real
   for maior que a de 95% dos sorteios.
2. **Quem foi bem continua bem?** As operações de cada estratégia são divididas ao meio por data. Na primeira metade,
   escolhe os 10 papéis de maior vantagem média, entre os que têm 5 operações ou mais. Na segunda metade, mede só esses 10.
   Entram as estratégias com pelo menos 20 papéis nessas condições. Passa se, juntando as estratégias, a vantagem dos
   escolhidos na segunda metade for de 0,30 ponto percentual ou mais, com o intervalo de 95% (meses sorteados com
   reposição) todo acima de zero.

Também é informada, sem peso na decisão, a correlação entre a vantagem de cada papel nas duas metades.

## Leitura
Só digo que "esta estratégia funciona neste papel" se as duas provas passarem. Se só uma passar, é indício e pede prova
nova. Se nenhuma passar, os melhores da lista são os sorteados da vez. Nada é ajustado depois, e o resultado entra aqui e
em `../registro.md`.

## Resultado (30/12/2026, uma rodada, `papeis.ts`)
Os totais das doze estratégias são iguais aos do app (operações, média e vantagem até a quarta casa). São 363 pares com 10
operações ou mais; quatro estratégias raras (Compressão, Choque, Recuo sem vendedores e Força) não têm nenhum.

**Prova 1: não passou.** Foram bem 109 dos 363 pares, e a sorte daria 107 (95% dos sorteios ficam em até 118).

**Prova 2: não passou.** Os 10 melhores papéis de cada estratégia na primeira metade tinham vantagem de +2,38 p.p. por
operação. Na segunda metade, os mesmos papéis tiveram -0,15 p.p. (intervalo de 95% de -0,99 a +0,85, 662 operações), igual
ao de todos os papéis juntos (-0,12). A correlação entre as metades é 0,06: saber que o papel foi bem não diz nada sobre
depois.

**Leitura:** houve papéis que foram bem, na quantidade que a sorte dá, e eles não continuaram bem. Os maiores da lista, só
para registro:

| Papel | Estratégia | Operações | Média por operação | Vantagem, p.p. |
|---|---|---|---|---|
| EMBR3 | Cruzamento 9 × 21 | 12 | +7,42% | +7,32 |
| PETR4 | Tartarugas 20 | 15 | +4,98% | +7,12 |
| EMBR3 | Ponto Contínuo | 14 | +4,43% | +4,57 |
| USIM5 | Setup 9.1 | 14 | +2,38% | +4,48 |
| UGPA3 | Tartarugas 20 | 15 | +5,36% | +4,03 |

Na outra ponta, CSAN3 com as Tartarugas deu -7,28% por operação em 16 operações.
