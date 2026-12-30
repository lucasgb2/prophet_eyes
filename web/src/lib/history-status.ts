/** Diário oficial da B3 de um papel: o que o Prophet tem guardado. */
export type HistoryStatus = {
  /** off: desligado, ou índice; loading: os anos antigos ainda estão sendo carregados; empty: o papel não está nos arquivos. */
  state: 'off' | 'loading' | 'done' | 'empty';
  detail?: string; // ano sendo carregado
  since?: number; // primeiro pregão guardado (epoch s)
  last?: number; // último pregão, só se o papel parou de negociar
  before?: string[]; // códigos antigos, já juntados na série
  now?: string; // o papel mudou para este código
  changed?: number; // estreia do código atual (epoch s)
};
