# Revisão do teste: onde ele pode estar errando

Escrito em 31/12/2026, **antes** de medir. O usuário pediu para procurar erro nas estratégias e nos testes, dos dois lados: o que o teste
aprova sem prestar (falso positivo) e o que ele reprova prestando (falso negativo). Os limites abaixo não mudam depois de ver os números.

**O que já se sabia ao escrever:** os resultados das doze estratégias na base longa (`catalogo.md`) e a calibragem em preços sorteados da base
curta. Nela, onde a vantagem verdadeira é zero, o IFR2 mostrou +0,04 p.p. e as estratégias com stop mais perto, de -0,03 a -0,10.

## A. O teste pode aprovar o que não presta?
| # | Suspeita | Como conferir | Limite |
|---|---|---|---|
| 1 | Olha o futuro em algum ponto | cortar os dados brutos em 12 datas, refazer tudo (ajuste, lista das 50, indicadores, sinais) e comparar com a base inteira | nenhuma operação encerrada antes do corte pode mudar |
| 2 | Conta errada no programa | refazer as doze em Python, sem código do app (`conferir.py` fazia cinco) | os mesmos números nas doze |
| 3 | Execução boa demais | exigir que o preço passe do alvo (não só encoste) e vender o stop um pouco pior; medir nos candles de 5 minutos quanto o stop escorrega | mudou 0,05 p.p. ou mais por operação em alguma: a simulação fica mais dura |
| 4 | Papel que some da lista (recuperação judicial) sai pelo último preço, sem o tombo da volta | achar o próximo preço de verdade desses papéis e refazer a média | 0,05 p.p. ou mais: corrige |
| 5 | Intervalo de 95% estreito, porque operações longas atravessam meses | reamostrar blocos de 1, 3, 6 e 12 meses | mais de 10% mais largo na média das doze: o bloco muda |
| 6 | A régua favorece ou castiga | vantagem média em preços sorteados, na base longa | mais de 0,10 p.p. em alguma: a régua muda |
| 7 | "Deu lucro" menor que o CDI | descontar de cada operação o CDI dos mesmos dias | sem limite: se alguma troca de sinal, a tela tem de dizer |
| 8 | Sorte por tentar demais | contar os testes já feitos e quantas aprovações a sorte daria | só informa |

## B. O teste pode reprovar o que presta?
| # | Suspeita | Como conferir | Limite |
|---|---|---|---|
| 9 | Exigente demais | plantar uma vantagem conhecida em preços sorteados e contar quantas vezes o teste a encontra | uma vantagem de 1 p.p. tem de ser aprovada em 80% das vezes nas estratégias com 1.500 operações ou mais |
| 10 | A régua do mesmo dia esconde quem acerta **quando** comprar | separar o resultado em três: comprar em qualquer dia, momento (os dias da estratégia contra os outros) e escolha do papel | o momento é real se o intervalo de 99,6% (doze comparações) fica acima de zero |
| 11 | Stop contado antes do alvo no mesmo dia | contar os casos, medir o pior e o melhor caso e ver a ordem verdadeira nos candles de 5 minutos | se o melhor caso muda algum veredito, a ordem precisa ser medida |
| 12 | Quedas falsas por bonificação (10%, por exemplo) disparam stop e sinal | achar as bonificações pela marca oficial do arquivo da B3 (EB) e refazer as operações | 1% ou mais das operações atingidas em alguma, ou 0,05 p.p.: corrige |
| 13 | Esperar a abertura do dia seguinte come o ganho | medir quanto o papel anda entre o fechamento do sinal e a abertura da compra, sozinho e contra os outros da lista | intervalo de 99,6% acima de zero: vira hipótese |
| 14 | Custo de 0,2% alto demais | comparar com as tarifas da B3 e dizer com que custo cada estratégia empataria | só informa |
| 15 | A regra pula compras boas (abertura já além do stop ou do alvo) | contar e medir o que teriam dado | só informa |

## O que faço com cada resposta
- **Erro de conta ou de dado:** corrijo, registro em `criterios.md`, a versão do teste sobe e as doze rodam de novo **uma vez**. Não é
  tentar outra vez até passar: as regras e os limites das estratégias não mudam.
- **Limite conhecido:** fica escrito aqui e, se muda a leitura de quem usa, na tela.
- **Achado que parece bom** (10 e 13): vira hipótese. Ele foi visto em 2012–2026, então não se prova ali. A prova é em 2005–2011, onde ninguém
  o mediu, com critério escrito antes.

## Depois da revisão
As dez estratégias que nunca rodaram em 2005–2011 (todas menos Tartarugas e IFR2) podem usar aqueles anos como prova independente, já com
os erros corrigidos. Os critérios dessa prova e os do estudo de risco são escritos em arquivos próprios, antes de rodar.

---

## Resultado (31/12/2026)
Três erros achados e corrigidos no app (12, 3 e um que não estava na lista: empates de arredondamento, visto na conferência 1). **Nenhum deles escondia uma estratégia boa: as doze rodaram de
novo e nenhum veredito mudou.**

### A. O teste pode aprovar o que não presta?
| # | Medido | Decisão |
|---|---|---|
| 1. Futuro | na primeira passagem, 2 operações mudavam com o corte: eram empates na 16ª casa, porque o ajuste de desdobramento muda o arredondamento. Corrigido: 12 cortes, 280.562 operações encerradas, nenhuma diferente | corrigido (critérios, item 19) |
| 2. Python | as doze iguais, em 2012–2026 e em 2001–2026 | certo |
| 3. Execução | exigir que o preço passe do alvo tira 0,03 p.p. do IFR2 e 0,02 do Ponto contínuo; exigir 0,05% além, 0,05 no IFR2. Nos candles de 5 minutos, o stop sai de 0,01% a 0,07% pior | no alvo, tocar não basta mais (item 21); o escorregão do stop cabe no custo de 0,2% |
| 4. Papel que some | os casos são incorporação e troca de código; nenhuma recuperação judicial saiu pela porta errada | certo. Limite conhecido: quem troca de código recomeça a contar 252 pregões |
| 5. Intervalo | blocos de 3, 6 e 12 meses alargam 0,3%, 3,6% e 6,1% | abaixo de 10%: não muda |
| 6. Régua | em 500 bases sorteadas, de -0,12 a +0,03 p.p.; três passam do limite: Ponto contínuo -0,120, Mola -0,110, Estratégia 2 -0,103 | **o limite mandava mudar a régua, e eu não mudei.** Ver abaixo |
| 7. CDI | das cinco que dão lucro, só a Compressão ganha do CDI dos mesmos dias | a tela mostra o CDI (item 20) |
| 8. Sorte | uns 64 testes com esta régua; a sorte daria de 0,2 a 0,6 aprovação; houve zero | informa |

**Por que a régua ficou (6).** O desvio não vem dela. No dia em que a mínima toca o stop, o preço costuma fechar acima dele (de 0,2% a 0,5% nos sorteios), e a régua vende no fechamento. Trocando só o preço
dessa venda, o desvio some (de +0,01 a +0,12). É um custo verdadeiro de vender no stop, e descontá-lo na régua o esconderia. Mesmo somando 0,12 à vantagem de todas, nenhum veredito muda. O achado virou hipótese e
passou em prova própria: `stop-no-fechamento.md`.

**Chance de aprovar por sorte.** Em 6.000 testes com preços sorteados na base longa, 18 passaram (0,30%). Na base curta eram 52 (0,87%).

### B. O teste pode reprovar o que presta?
| # | Medido | Decisão |
|---|---|---|
| 9. Exigência | com 1 p.p. plantado, aprova: Setup 9.1, IFR2, Recuo e Estratégia 2 em 100%, Mola 99%, Ponto 97%, Cruzamento 91%, Tartarugas 85% | passa dos 80% em todas com 1.500 operações ou mais |
| | com poucas operações: Força em dia ruim 91%, Recuo sem vendedores 70%, Choque 32%, **Compressão 5%** (com 3 p.p. plantados, 27%) | **a Compressão não pode ser julgada com o que há**: "não provou" nela quer dizer "faltam operações" |
| 10. Momento | nenhum intervalo de 99,6% acima de zero | encerrado |
| 11. Stop e alvo no mesmo dia | Mola em 2,3% das operações; no melhor caso vai de -0,40% para -0,36%. Nas outras, 0,4% ou menos | nenhum veredito muda |
| 12. Bonificação | 207 quedas falsas nas mais negociadas desde 2012. Erro no preço antigo contra o Yahoo: de 11,9% para 1,1%; nos papéis que não serviram para montar a conta, de 13,7% para 1,6% | corrigido (item 18). Limite conhecido: direito de subscrição |
| 13. Esperar a abertura | positivo em cinco das doze em 2012–2026; na prova de 2001–2012, não passou | encerrado (`terceira-prova.md`) |
| 14. Custo que empata | Compressão 6,01%; Cruzamento 0,81; Tartarugas 0,66; Choque 0,47; Ponto 0,21; Recuo 0,16; Setup 0,11; IFR2 0,05; Estratégia 2 0,01; Recuo s/ vendedores, Mola e Força perdem até sem custo | informa: o custo não é o que reprova |
| 15. Compras puladas | de 0 a 44 por estratégia | não pesa |

### Fora da lista: o pregão de 26/10/2026
Na conferência final, papéis demais saltavam no mesmo dia (CYRE3 abriu 50% abaixo). **É real, não é erro de dado:** o Ibovespa caiu 14%, e o Yahoo tem os mesmos preços ao centavo. O dia pesa na média, mas não decide:
sem as operações compradas nele, o Cruzamento vai de +0,61% para +0,74%, as Tartarugas de +0,46% para +0,64%, o Choque de +0,27% para +0,75%, e as vantagens mudam no máximo 0,20 p.p. (0,08 fora o Choque). Nenhum
veredito muda. Para o risco, a lição é maior: as 17 posições do IFR2 naquele dia terminaram em -21% na média. Com abertura muito abaixo do stop, ele não segura a perda; o que segura é o tamanho da posição.

### O que veio depois
- `terceira-prova.md`: as doze em 2001–2012. Nenhuma aprovada.
- `risco.md`: filtro de mercado, tamanho por risco e força relativa. Nenhum passou.
- `stop-no-fechamento.md`: **passou**, +0,11 p.p. por operação. É opção no app.
