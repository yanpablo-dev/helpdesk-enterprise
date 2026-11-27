// Regras de prioridade e SLA (puras, sem banco — fáceis de testar).

export const PRIORITIES = ['critica', 'alta', 'media', 'baixa'];
export const OPEN_STATUSES = ['novo', 'em_atendimento', 'aguardando_solicitante'];
export const FINAL_STATUSES = ['resolvido', 'fechado', 'cancelado'];

// Matriz impacto × urgência (padrão ITIL)
const MATRIX = {
  alto:  { alta: 'critica', media: 'alta',  baixa: 'media' },
  medio: { alta: 'alta',    media: 'media', baixa: 'baixa' },
  baixo: { alta: 'media',   media: 'baixa', baixa: 'baixa' },
};

export function priorityFrom(impact, urgency) {
  const p = MATRIX[impact]?.[urgency];
  if (!p) throw new Error(`Impacto/urgência inválidos: ${impact}/${urgency}`);
  return p;
}

export const DEFAULT_SLA = {
  critica: { response_minutes: 15,  resolution_minutes: 4 * 60,  warn_percent: 75 },
  alta:    { response_minutes: 30,  resolution_minutes: 8 * 60,  warn_percent: 75 },
  media:   { response_minutes: 120, resolution_minutes: 24 * 60, warn_percent: 75 },
  baixa:   { response_minutes: 240, resolution_minutes: 72 * 60, warn_percent: 80 },
};

const MIN = 60_000;

/** Prazos de resposta e solução a partir da abertura. */
export function dueDates(createdAt, policy) {
  const t = new Date(createdAt).getTime();
  return {
    response_due_at: new Date(t + policy.response_minutes * MIN),
    resolution_due_at: new Date(t + policy.resolution_minutes * MIN),
  };
}

/** Minutos inteiros entre duas datas (nunca negativo). */
export function minutesBetween(a, b) {
  return Math.max(0, Math.round((new Date(b) - new Date(a)) / MIN));
}

/**
 * Situação do SLA de solução de um chamado num instante.
 * O prazo efetivo é o prazo original + o tempo em que o relógio ficou pausado.
 */
export function slaState(ticket, policy, now = new Date()) {
  const nowMs = new Date(now).getTime();
  const pausedNow = ticket.paused_since ? minutesBetween(ticket.paused_since, now) : 0;
  const pausedTotal = (ticket.paused_minutes || 0) + pausedNow;
  const due = new Date(ticket.resolution_due_at).getTime() + pausedTotal * MIN;
  const start = new Date(ticket.created_at).getTime();
  const end = ticket.resolved_at ? new Date(ticket.resolved_at).getTime() : nowMs;
  // percentual do prazo consumido, sem contar o tempo pausado
  const total = Math.max(1, new Date(ticket.resolution_due_at).getTime() - start);
  const elapsedPercent = Math.round(((end - start - pausedTotal * MIN) / total) * 100);

  let status;
  if (ticket.resolved_at || FINAL_STATUSES.includes(ticket.status)) {
    status = ticket.resolution_breached || (ticket.resolved_at && new Date(ticket.resolved_at).getTime() > due) ? 'violado' : 'cumprido';
  } else if (ticket.paused_since) {
    status = 'pausado';
  } else if (nowMs > due) {
    status = 'violado';
  } else if (elapsedPercent >= (policy?.warn_percent ?? 75)) {
    status = 'em_risco';
  } else {
    status = 'no_prazo';
  }

  return {
    status,
    effective_due_at: new Date(due).toISOString(),
    remaining_minutes: Math.round((due - end) / MIN),
    elapsed_percent: Math.max(0, elapsedPercent),
    paused_minutes: pausedTotal,
  };
}

/** Tempo líquido de resolução em minutos (descontando pausas). */
export function netResolutionMinutes(ticket) {
  if (!ticket.resolved_at) return null;
  return Math.max(0, minutesBetween(ticket.created_at, ticket.resolved_at) - (ticket.paused_minutes || 0));
}

// Transições de status permitidas
const TRANSITIONS = {
  novo: ['em_atendimento', 'aguardando_solicitante', 'resolvido', 'cancelado'],
  em_atendimento: ['aguardando_solicitante', 'resolvido', 'cancelado'],
  aguardando_solicitante: ['em_atendimento', 'resolvido', 'cancelado'],
  resolvido: ['fechado', 'em_atendimento'], // reabertura volta para atendimento
  fechado: [],
  cancelado: [],
};

export function canTransition(from, to) {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export const STATUS_LABEL = {
  novo: 'Novo',
  em_atendimento: 'Em atendimento',
  aguardando_solicitante: 'Aguardando solicitante',
  resolvido: 'Resolvido',
  fechado: 'Fechado',
  cancelado: 'Cancelado',
};

export const PRIORITY_LABEL = { critica: 'Crítica', alta: 'Alta', media: 'Média', baixa: 'Baixa' };
