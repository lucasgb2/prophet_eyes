import type { ComponentType, ReactNode } from 'react';
import TelegramPanel from './TelegramPanel';
import SimulationPanel from './SimulationPanel';
import type { Candle, Timeframe } from '@/lib/types';
import type { Trade } from '@/lib/backtest';
import type { MarketId } from '@/lib/markets';
import TradePanel from './TradePanel';
import NewsPanel from './NewsPanel';
import RiskPanel from './RiskPanel';
import JournalPanel from './JournalPanel';
import RobotPanel from './RobotPanel';
import ValidatePanel from './ValidatePanel';
import ScanPanel from './ScanPanel';
import PortfolioPanel from './PortfolioPanel';
import PerformancePanel from './PerformancePanel';
import SuggestPanel, { type SuggestCtx } from './SuggestPanel';
import type { IndicatorId } from '@/lib/indicators';

/** Contexto repassado a cada ferramenta da barra lateral (a aba/ativo atual). */
export type ToolCtx = {
  market: MarketId; symbol: string; timeframe: string;
  /** Timeframes que o papel permite (o plano da brapi limita alguns). */
  timeframes?: Timeframe[];
  /** Ambiente dos dados na Binance. */
  env?: string;
  candles: Candle[]; indicators: string[];
  /** A simulação publica as operações para o gráfico desenhar (null limpa). */
  onTrades?: (t: Trade[] | null) => void;
  /** Abre um papel da B3 numa aba (usado pela varredura). */
  onOpen?: (symbol: string) => void;
  /** A carteira mudou (compra, venda ou stop): a tela principal confere de novo. */
  onPortfolioChange?: () => void;
  /** Preenchimento vindo de um cartão de indicador (“Acompanhar”). */
  preset?: { symbol: string; indicator: IndicatorId } | null;
  /** Abre uma estratégia na aba Estratégias. */
  onStrategy?: (id: number) => void;
  /** O plano da brapi bloqueia este timeframe para este papel? */
  blocked?: (tf: string, p: { market: string; symbol: string }) => boolean;
  /** Ranking dos indicadores da aba (painel “Indicadores sugeridos”). */
  suggest?: SuggestCtx;
};

/** `markets`: em quais mercados a ferramenta aparece (ausente = todos). */
export type Tool = { id: string; title: string; /** Nome curto mostrado na barra lateral expandida (ausente = o título). */ label?: string; icon: ReactNode; /** Texto da ajuda (“?”): a pergunta que a ferramenta responde e como. */ help?: { question: string; text: ReactNode }; markets?: MarketId[]; /** Abre numa janela larga em vez do painel lateral. */ modal?: boolean; /** Ocupa a tela principal, numa aba própria ao lado das abas dos papéis. */ tab?: boolean; Panel: ComponentType<{ ctx: ToolCtx }> };

const svg = (d: ReactNode) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);

/**
 * Para adicionar uma ferramenta nova à barra lateral direita: crie o painel em components/tools/
 * e acrescente um item aqui (id único, título, ícone e Panel). A barra e o painel deslizante são genéricos.
 */
export const TOOLS: Tool[] = [
  {
    id: 'ajuda',
    title: 'Ajuda: o que cada ferramenta faz',
    label: 'Ajuda',
    modal: true,
    icon: svg(<><circle cx="12" cy="12" r="9" /><path d="M9.2 9.2a2.8 2.8 0 0 1 5.5.8c0 1.9-2.7 2.3-2.7 3.8M12 17h.01" /></>),
    Panel: HelpPanel,
  },
  {
    id: 'carteira',
    title: 'Carteira e stops',
    help: { question: 'Como estão as minhas posições?', text: 'Mostra as compras reais abertas no diário, com o preço de agora, a distância até o stop e quanto você perde se todos baterem. Avisa quando um stop é atingido. Dá para mudar os stops e registrar a venda. É um aviso, não uma ordem na corretora.' },
    modal: true,
    icon: svg(<><path d="M3 7a2 2 0 0 1 2-2h12v3M3 7v11a2 2 0 0 0 2 2h15V8H5a2 2 0 0 1-2-1Z" /><path d="M16 14h.01" /></>),
    Panel: PortfolioPanel,
  },
  {
    id: 'varredura',
    help: { question: 'O que olhar hoje?', text: 'Lista as ações da B3 que deram sinal no último pregão fechado, com quanto cada sinal já superou a régua naquele papel. Clique num papel para abrir a aba dele. É uma lista para investigar, não para comprar: com centenas de papéis, parte dos números bons é sorte.' },
    title: 'Varredura de hoje',
    modal: true,
    icon: svg(<><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4M11 8v3l2 2" /></>),
    Panel: ScanPanel,
  },
  {
    id: 'sugeridos',
    help: { question: 'Qual indicador costuma funcionar neste papel?', text: 'Ordena os indicadores do papel e do timeframe da aba por quanto as compras de cada um superaram, no passado, comprar em um candle qualquer (a régua), e mostra o preço de fechamento que faria cada um dar sinal hoje. “Aplicar” liga no gráfico; “Acompanhar” abre a aba Robôs já com ele. Não é recomendação: confira quantas compras há e se a vantagem se repete nas duas metades.' },
    title: 'Indicadores sugeridos',
    icon: svg(<><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z" /></>),
    Panel: SuggestPanel,
  },
  {
    id: 'telegram',
    help: { question: 'Como sou avisado?', text: 'Cadastre aqui o seu chat do Telegram, para receber os avisos mesmo com o app fechado, e crie alertas de preço ou de RSI. Às 8h30 dos dias de pregão chega um resumo da carteira e dos sinais.' },
    title: 'Notificações (Telegram)',
    icon: svg(<><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></>),
    Panel: TelegramPanel,
  },
  {
    id: 'simulacao',
    help: { question: 'Como essa regra teria ido?', text: 'Aplica um ou mais indicadores ao histórico que está no gráfico e marca nele cada entrada e saída. Para juntar condições em passos, use a aba Estratégias. Cuidado: mexendo nas opções até o passado ficar bonito, quase qualquer regra parece boa.' },
    title: 'Simulação de operações',
    icon: svg(<><path d="M3 3v18h18" /><path d="m7 15 4-5 3 3 5-7" /></>),
    Panel: SimulationPanel,
  },
  {
    id: 'risco',
    help: { question: 'Quanto comprar?', text: 'Você diz o capital, quanto aceita perder e onde fica o stop loss; ela diz a quantidade. Não envia nem grava nada.' },
    title: 'Calculadora de risco',
    icon: svg(<><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01" /></>),
    Panel: RiskPanel,
  },
  {
    id: 'diario',
    help: { question: 'O que eu fiz de fato?', text: 'Anote as suas compras e vendas de verdade, com o motivo, e veja o resultado acumulado. Nada é enviado à corretora.' },
    title: 'Diário de operações',
    icon: svg(<><path d="M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6Z" /><path d="M6 3v18M10 8h5M10 12h5M4 7h2M4 12h2M4 17h2" /></>),
    Panel: JournalPanel,
  },
  {
    id: 'desempenho',
    help: { question: 'Estou indo bem?', text: 'Mede as operações reais encerradas: resultado em múltiplos do risco, maior queda, se os stops foram respeitados, comparação com CDI e Ibovespa e o resultado por tipo de entrada. Com menos de 30 operações, ainda é cedo para concluir.' },
    title: 'Desempenho',
    modal: true,
    icon: svg(<><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>),
    Panel: PerformancePanel,
  },
  {
    id: 'robo',
    help: { question: 'Continua funcionando daqui para a frente?', text: 'Compra e vende de mentira, sozinho, seguindo um indicador ou uma estratégia, com candles que ainda vão acontecer. Roda com o app fechado e avisa pelo Telegram. É a prova mais honesta, mas leva semanas ou meses. Abre na aba Robôs, onde se escolhe o papel e o que cada robô segue.' },
    title: 'Robô de teste',
    tab: true,
    icon: svg(<><rect x="4" y="8" width="16" height="11" rx="2" /><path d="M12 4v4M9 13h.01M15 13h.01M9 16h6M2 13h2M20 13h2" /></>),
    Panel: RobotPanel,
  },
  {
    id: 'validacao',
    help: { question: 'Dá para confiar na escolha?', text: 'Escolhe o melhor indicador num trecho do histórico e mede o resultado no trecho seguinte, que não foi usado na escolha, repetindo isso ao longo do tempo.' },
    title: 'Teste fora da amostra',
    modal: true,
    icon: svg(<><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" /><path d="M7.5 15h9" /></>),
    Panel: ValidatePanel,
  },
  {
    id: 'noticias',
    help: { question: 'O que saiu sobre o papel?', text: 'Notícias do papel e do mercado, com a reação do preço depois delas. O sino daqui avisa de notícias novas daquele papel.' },
    title: 'Notícias',
    icon: svg(<><path d="M4 5h13v13a1 1 0 0 0 1 1H6a2 2 0 0 1-2-2Z" /><path d="M17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12h7M7 15h4" /></>),
    Panel: NewsPanel,
  },
  {
    id: 'operar',
    help: { question: 'Como envio uma ordem?', text: 'Envia e cancela ordens na Binance, em homologação (sem dinheiro) ou em produção (dinheiro real). Aparece só nas abas da Binance.' },
    title: 'Operar (Binance)',
    markets: ['binance'],
    icon: svg(<><path d="M7 4v16M7 4 4 7M7 4l3 3" /><path d="M17 20V4m0 16-3-3m3 3 3-3" /></>),
    Panel: TradePanel,
  },
];

/** Ajuda geral: montada a partir do campo `help` de cada ferramenta, para não ficar desatualizada. */
function HelpPanel() {
  return (
    <div className="stack">
      <section>
        <h4>Barra de ferramentas</h4>
        <table>
          <thead><tr><th>Ferramenta</th><th>Pergunta que responde</th><th>O que faz</th></tr></thead>
          <tbody>{TOOLS.filter((t) => t.help).map((t) => (
            <tr key={t.id}><td><span className="helptool">{t.icon}<b>{t.title}</b></span></td><td>{t.help!.question}</td><td>{t.help!.text}</td></tr>))}</tbody>
        </table>
        <p className="muted">O botão no topo da barra (« e ») expande a barra para mostrar o nome de cada ferramenta e a recolhe para só os ícones. A escolha fica guardada neste navegador.</p>
      </section>
      <section>
        <h4>Na tela principal</h4>
        <ul>
          <li><b>Sino de sinais:</b> um só para tudo. Ligado, avisa quando qualquer indicador der sinal: no navegador, para a aba que está aberta; pelo Telegram, para todas as abas, mesmo com o app fechado.</li>
          <li><b>Indicadores:</b> ligam e desligam os desenhos no gráfico. O “?” ao lado explica cada um. O VWAP só existe em timeframes de minutos.</li>
          <li><b>Aba Estratégias:</b> a lista compara todas as estratégias, medidas do mesmo jeito no passado: 5 clássicas das escolas, 5 criadas para o Prophet e as suas. O quadro acima da tabela diz em que timeframe, papéis e período os números se apoiam; em “Um papel”, ele fica amarelo quando há pouco histórico e vermelho quando não há dados para o teste. Clique em uma para ver o <b>Desempenho</b> (o veredito, os critérios e cada operação no gráfico), as <b>Regras</b> e onde ela está em uso. Em <b>Robôs e avisos</b> ela é posta para trabalhar: robôs que operam de mentira e avisos no Telegram. “Nova estratégia” monta a sua em passos, do zero ou a partir de outra. Nunca envia ordens.</li>
          <li><b>Aba Estudos:</b> perguntas testadas contra o passado, como o que acontece entrando na abertura do pregão (com dados do Yahoo ou os minutos gravados do Profit), e a conferência diária dos dados do Profit.</li>
          <li><b>Preço real:</b> atualiza o último candle ao vivo. Na B3 vem do Profit (tempo real) quando a ponte está ligada; senão, do yfinance e, por último, da brapi.</li>
          <li><b>Papéis em sincronia com o Profit:</b> são os da lista de RTD do próprio Profit; inclua ou tire um papel lá e o Prophet acompanha sozinho. Eles têm a etiqueta “Profit” na busca e um ponto na aba: verde, sincronizando; amarelo, o Profit ainda não carregou o papel (abra-o nele); cinza, Profit fechado, sem login, ou ponte parada.</li>
          <li><b>Barra de status (rodapé):</b> mostra de onde vêm o preço e os candles e avisa em vermelho quando nenhuma fonte entrega. Em “Origem dos dados” você escolhe: <b>Automático</b> (usa o Profit e cai para as APIs se ele falhar), <b>Só Profit</b> (sem cair para outra fonte; os candles são os de minuto gravados pela ponte) ou <b>Só APIs</b> (yfinance e brapi, ignora o Profit). Robôs, alertas e o Telegram usam sempre o Automático.</li>
        </ul>
      </section>
      <section>
        <h4>Dúvidas comuns</h4>
        <p><b>Simulação, teste fora da amostra e robô não são a mesma coisa?</b></p>
        <p className="muted">Não. A simulação olha o passado com a regra que você escolheu olhando para ele. O teste fora da amostra também usa o passado, mas mede em um trecho que não serviu para escolher. O robô só usa o que acontecer depois de ligado.</p>
        <p><b>Calculadora ou diário?</b></p>
        <p className="muted">A calculadora é antes de comprar (quanto). O diário é depois (o que foi feito).</p>
        <p><b>Em que ordem usar?</b></p>
        <p className="muted">Uma sugestão: varredura para achar o papel; estratégia testada no histórico (ou simulação e teste fora da amostra, se for um indicador só) para desconfiar do sinal; robô para observar um tempo; calculadora para o tamanho da compra; diário para registrar; desempenho para julgar, depois de várias operações.</p>
        <p><b>Alguma delas recomenda comprar?</b></p>
        <p className="muted">Não. Todas descrevem regras e o que já aconteceu. A decisão é sua.</p>
      </section>
    </div>
  );
}
