// Regras de negócio dos chamados: abertura, transições, comentários, escalonamento e varredura de SLA.
import {
  priorityFrom, dueDates, slaState, minutesBetween, canTransition,
  OPEN_STATUSES, STATUS_LABEL, PRIORITY_LABEL, DEFAULT_SLA,
} from './sla.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const code = (number) => `HD-${number}`;

export async function getPolicies(q) {
  const { rows } = await q.query('SELECT * FROM sla_policies');
  const map = { ...DEFAULT_SLA };
  for (const r of rows) map[r.priority] = r;
  return map;
}

export async function logEvent(q, ticketId, actorId, kind, data = {}, at = new Date()) {
  await q.query(
    'INSERT INTO ticket_events (ticket_id, actor_id, kind, data, created_at) VALUES ($1, $2, $3, $4, $5)',
    [ticketId, actorId, kind, JSON.stringify(data), at],
  );
}

export async function notify(q, userIds, ticketId, kind, message, at = new Date()) {
  const unique = [...new Set(userIds.filter(Boolean))];
  for (const uid of unique) {
    await q.query(
      'INSERT INTO notifications (user_id, ticket_id, kind, message, created_at) VALUES ($1, $2, $3, $4, $5)',
      [uid, ticketId, kind, message, at],
    );
  }
}

async function teamMemberIds(q, teamId) {
  if (!teamId) return [];
  const { rows } = await q.query('SELECT user_id FROM team_members WHERE team_id = $1', [teamId]);
  return rows.map((r) => r.user_id);
}

async function adminIds(q) {
  const { rows } = await q.query("SELECT id FROM users WHERE role = 'admin' AND active");
  return rows.map((r) => r.id);
}

/** Acrescenta informações calculadas (código, rótulos e SLA) ao chamado. */
export function decorate(ticket, policies, now = new Date()) {
  const policy = policies[ticket.priority];
  return {
    ...ticket,
    code: code(ticket.number),
    status_label: STATUS_LABEL[ticket.status],
    priority_label: PRIORITY_LABEL[ticket.priority],
    sla: slaState(ticket, policy, now),
    response_sla: ticket.first_response_at
      ? (new Date(ticket.first_response_at) > new Date(ticket.response_due_at) ? 'violado' : 'cumprido')
      : (new Date(now) > new Date(ticket.response_due_at) ? 'violado' : 'pendente'),
  };
}

export async function loadTicket(q, id) {
  const { rows } = await q.query('SELECT * FROM tickets WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Chamado não encontrado.');
  return rows[0];
}

export function assertCanView(user, ticket) {
  if (user.role === 'solicitante' && ticket.requester_id !== user.id) {
    throw new HttpError(404, 'Chamado não encontrado.');
  }
}

// ---------------------------------------------------------------- abertura

export async function createTicket(db, user, input, now = new Date()) {
  const title = String(input.title || '').trim();
  const description = String(input.description || '').trim();
  if (title.length < 5) throw new HttpError(400, 'Informe um título com pelo menos 5 caracteres.');
  if (description.length < 10) throw new HttpError(400, 'Descreva o problema com pelo menos 10 caracteres.');

  const impact = input.impact || 'medio';
  const urgency = input.urgency || 'media';
  let priority;
  try {
    priority = priorityFrom(impact, urgency);
  } catch (e) {
    throw new HttpError(400, e.message);
  }

  // técnicos/administradores podem abrir em nome de outra pessoa (ex.: chamado por telefone)
  let requesterId = user.id;
  if (input.requester_id && user.role !== 'solicitante') requesterId = Number(input.requester_id);

  return db.tx(async (q) => {
    let category = null;
    if (input.category_id) {
      const { rows } = await q.query('SELECT * FROM categories WHERE id = $1 AND active', [input.category_id]);
      category = rows[0];
      if (!category) throw new HttpError(400, 'Categoria inválida.');
    }
    const policies = await getPolicies(q);
    const due = dueDates(now, policies[priority]);
    const { rows } = await q.query(
      `INSERT INTO tickets (title, description, type, impact, urgency, priority, requester_id, team_id, category_id,
         channel, created_at, updated_at, response_due_at, resolution_due_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12,$13) RETURNING *`,
      [title, description, category?.ticket_type || input.type || 'incidente', impact, urgency, priority, requesterId,
        category?.default_team_id || null, category?.id || null, input.channel || 'portal', now,
        due.response_due_at, due.resolution_due_at],
    );
    const ticket = rows[0];
    await logEvent(q, ticket.id, user.id, 'aberto', { priority, impact, urgency }, now);
    const members = await teamMemberIds(q, ticket.team_id);
    await notify(q, members, ticket.id, 'novo_chamado',
      `${code(ticket.number)} · novo chamado ${PRIORITY_LABEL[priority].toLowerCase()} na fila: ${title}`, now);
    return ticket;
  });
}

// ---------------------------------------------------------------- atualização pela equipe

export async function updateTicket(db, user, id, changes, now = new Date()) {
  return db.tx(async (q) => {
    const t = await loadTicket(q, id);
    const policies = await getPolicies(q);
    const set = {};
    const notes = [];

    if (changes.assignee_id !== undefined && changes.assignee_id !== t.assignee_id) {
      const assigneeId = changes.assignee_id ? Number(changes.assignee_id) : null;
      if (assigneeId) {
        const { rows } = await q.query("SELECT id, name FROM users WHERE id = $1 AND role IN ('tecnico','admin') AND active", [assigneeId]);
        if (!rows[0]) throw new HttpError(400, 'Responsável precisa ser um técnico ativo.');
        await notify(q, [assigneeId !== user.id && assigneeId], t.id, 'atribuido',
          `${code(t.number)} foi atribuído a você: ${t.title}`, now);
        notes.push(['atribuido', { to: rows[0].name, to_id: assigneeId }]);
      } else {
        notes.push(['atribuido', { to: null }]);
      }
      set.assignee_id = assigneeId;
    }

    if (changes.team_id !== undefined && Number(changes.team_id) !== t.team_id) {
      const { rows } = await q.query('SELECT id, name FROM teams WHERE id = $1', [changes.team_id]);
      if (!rows[0]) throw new HttpError(400, 'Fila inválida.');
      set.team_id = rows[0].id;
      notes.push(['fila', { to: rows[0].name }]);
      await notify(q, await teamMemberIds(q, rows[0].id), t.id, 'fila',
        `${code(t.number)} foi transferido para a fila ${rows[0].name}`, now);
    }

    if (changes.category_id !== undefined && Number(changes.category_id) !== t.category_id) {
      set.category_id = changes.category_id ? Number(changes.category_id) : null;
      notes.push(['categoria', { to_id: set.category_id }]);
    }

    let priority = t.priority;
    if (changes.impact || changes.urgency || changes.priority) {
      const impact = changes.impact || t.impact;
      const urgency = changes.urgency || t.urgency;
      // a matriz define a prioridade; o técnico pode sobrescrever informando a prioridade
      priority = changes.priority || priorityFrom(impact, urgency);
      if (!policies[priority]) throw new HttpError(400, 'Prioridade inválida.');
      Object.assign(set, { impact, urgency, priority });
      if (priority !== t.priority) {
        Object.assign(set, dueDates(t.created_at, policies[priority]));
        set.sla_warned = false;
        notes.push(['prioridade', { from: t.priority, to: priority, reason: changes.reason || null }]);
      }
    }

    if (changes.status && changes.status !== t.status) {
      Object.assign(set, applyStatus(t, changes.status,
        { ...changes, priority, resolution_due_at: set.resolution_due_at }, policies, now));
      notes.push(['status', { from: t.status, to: changes.status }]);
    }

    if (!t.first_response_at && set.status && t.status === 'novo') set.first_response_at = now;

    const keys = Object.keys(set);
    if (keys.length === 0) return t;
    set.updated_at = now;
    const cols = Object.keys(set);
    const { rows } = await q.query(
      `UPDATE tickets SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
      [t.id, ...cols.map((c) => set[c])],
    );
    for (const [kind, data] of notes) await logEvent(q, t.id, user.id, kind, data, now);
    if (set.status) {
      await notify(q, [t.requester_id !== user.id && t.requester_id], t.id, 'status',
        `${code(t.number)} mudou para "${STATUS_LABEL[set.status]}"`, now);
    }
    return rows[0];
  });
}

/** Calcula os campos alterados por uma mudança de status (inclui pausa/retomada do SLA). */
function applyStatus(t, to, changes, policies, now) {
  if (!canTransition(t.status, to)) {
    throw new HttpError(409, `Não é possível passar de "${STATUS_LABEL[t.status]}" para "${STATUS_LABEL[to]}".`);
  }
  const set = { status: to };
  let paused = t.paused_minutes;
  if (t.paused_since) {
    paused += minutesBetween(t.paused_since, now);
    set.paused_minutes = paused;
    set.paused_since = null;
  }
  if (to === 'aguardando_solicitante') set.paused_since = now;

  if (to === 'resolvido') {
    const solution = String(changes.solution || '').trim();
    if (solution.length < 5) throw new HttpError(400, 'Descreva a solução aplicada para resolver o chamado.');
    set.solution = solution;
    set.resolved_at = now;
    const state = slaState({ ...t, paused_minutes: paused, paused_since: null, resolved_at: now, status: 'em_atendimento',
      resolution_due_at: changes.resolution_due_at || t.resolution_due_at }, policies[changes.priority]);
    set.resolution_breached = t.resolution_breached || state.remaining_minutes < 0;
  }
  if (to === 'em_atendimento' && t.status === 'resolvido') {
    // reabertura
    set.resolved_at = null;
    set.solution = null;
    set.satisfaction = null;
  }
  if (to === 'fechado') set.closed_at = now;
  if (to === 'cancelado') set.closed_at = now;
  return set;
}

// ---------------------------------------------------------------- ações do solicitante

export async function requesterAction(db, user, id, action, body = {}, now = new Date()) {
  return db.tx(async (q) => {
    const t = await loadTicket(q, id);
    if (t.requester_id !== user.id) throw new HttpError(403, 'Apenas o solicitante pode fazer isso.');
    const set = { updated_at: now };
    let event;
    if (action === 'cancelar') {
      if (!OPEN_STATUSES.includes(t.status)) throw new HttpError(409, 'Só é possível cancelar chamados em aberto.');
      Object.assign(set, applyStatus(t, 'cancelado', {}, {}, now));
      event = ['status', { from: t.status, to: 'cancelado', by: 'solicitante' }];
    } else if (action === 'reabrir') {
      if (t.status !== 'resolvido') throw new HttpError(409, 'Só é possível reabrir chamados resolvidos.');
      const motivo = String(body.reason || '').trim();
      if (motivo.length < 5) throw new HttpError(400, 'Conte por que o problema não foi resolvido.');
      Object.assign(set, applyStatus(t, 'em_atendimento', {}, {}, now));
      await q.query('INSERT INTO comments (ticket_id, author_id, body, created_at) VALUES ($1,$2,$3,$4)',
        [t.id, user.id, `Reaberto: ${motivo}`, now]);
      event = ['reaberto', { reason: motivo }];
      await notify(q, [t.assignee_id, ...(t.assignee_id ? [] : await teamMemberIds(q, t.team_id))], t.id, 'reaberto',
        `${code(t.number)} foi reaberto pelo solicitante`, now);
    } else if (action === 'confirmar') {
      if (t.status !== 'resolvido') throw new HttpError(409, 'O chamado ainda não foi resolvido.');
      Object.assign(set, applyStatus(t, 'fechado', {}, {}, now));
      event = ['status', { from: 'resolvido', to: 'fechado', by: 'solicitante' }];
    } else if (action === 'avaliar') {
      if (!['resolvido', 'fechado'].includes(t.status)) throw new HttpError(409, 'Avalie depois que o chamado for resolvido.');
      const nota = Number(body.rating);
      if (!(nota >= 1 && nota <= 5)) throw new HttpError(400, 'A nota vai de 1 a 5.');
      set.satisfaction = nota;
      set.satisfaction_comment = String(body.comment || '').trim() || null;
      event = ['avaliado', { rating: nota }];
    } else {
      throw new HttpError(400, 'Ação desconhecida.');
    }
    const cols = Object.keys(set);
    const { rows } = await q.query(
      `UPDATE tickets SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
      [t.id, ...cols.map((c) => set[c])],
    );
    await logEvent(q, t.id, user.id, event[0], event[1], now);
    return rows[0];
  });
}

// ---------------------------------------------------------------- comentários

export async function addComment(db, user, id, input, now = new Date()) {
  const body = String(input.body || '').trim();
  if (!body) throw new HttpError(400, 'Escreva o comentário.');
  const staff = user.role !== 'solicitante';
  const internal = staff && Boolean(input.internal);
  return db.tx(async (q) => {
    const t = await loadTicket(q, id);
    assertCanView(user, t);
    if (['fechado', 'cancelado'].includes(t.status)) throw new HttpError(409, 'Chamado encerrado não recebe comentários.');
    const { rows } = await q.query(
      'INSERT INTO comments (ticket_id, author_id, body, internal, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [t.id, user.id, body, internal, now],
    );
    const set = { updated_at: now };
    if (staff && !internal && !t.first_response_at) set.first_response_at = now;
    if (staff && !internal && t.status === 'novo') Object.assign(set, applyStatus(t, 'em_atendimento', {}, {}, now));
    // resposta do solicitante retoma o relógio do SLA
    if (!staff && t.status === 'aguardando_solicitante') {
      Object.assign(set, applyStatus(t, 'em_atendimento', {}, {}, now));
      await logEvent(q, t.id, user.id, 'status', { from: t.status, to: 'em_atendimento', by: 'resposta do solicitante' }, now);
    }
    const cols = Object.keys(set);
    await q.query(`UPDATE tickets SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`,
      [t.id, ...cols.map((c) => set[c])]);
    if (!internal) {
      const targets = staff
        ? [t.requester_id]
        : [t.assignee_id, ...(t.assignee_id ? [] : await teamMemberIds(q, t.team_id))];
      await notify(q, targets.filter((u) => u !== user.id), t.id, 'comentario',
        `${code(t.number)} · novo comentário de ${user.name}`, now);
    }
    return rows[0];
  });
}

// ---------------------------------------------------------------- escalonamento manual

export async function escalate(db, user, id, input, now = new Date()) {
  const reason = String(input.reason || '').trim();
  if (reason.length < 5) throw new HttpError(400, 'Informe o motivo do escalonamento.');
  return db.tx(async (q) => {
    const t = await loadTicket(q, id);
    if (!OPEN_STATUSES.includes(t.status)) throw new HttpError(409, 'Só chamados em aberto podem ser escalonados.');
    let teamId = input.team_id ? Number(input.team_id) : null;
    if (!teamId && t.team_id) {
      const { rows } = await q.query('SELECT escalation_team_id FROM teams WHERE id = $1', [t.team_id]);
      teamId = rows[0]?.escalation_team_id || null;
    }
    const set = { escalation_level: t.escalation_level + 1, updated_at: now };
    let teamName = null;
    if (teamId && teamId !== t.team_id) {
      const { rows } = await q.query('SELECT id, name FROM teams WHERE id = $1', [teamId]);
      if (!rows[0]) throw new HttpError(400, 'Fila de destino inválida.');
      set.team_id = teamId;
      set.assignee_id = null;
      teamName = rows[0].name;
    }
    const cols = Object.keys(set);
    const { rows } = await q.query(
      `UPDATE tickets SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
      [t.id, ...cols.map((c) => set[c])],
    );
    await logEvent(q, t.id, user.id, 'escalonado',
      { level: set.escalation_level, to_team: teamName, reason, mode: 'manual' }, now);
    const targets = [...(teamName ? await teamMemberIds(q, teamId) : []), ...await adminIds(q)];
    await notify(q, targets.filter((u) => u !== user.id), t.id, 'escalonado',
      `${code(t.number)} escalonado (nível ${set.escalation_level})${teamName ? ` para ${teamName}` : ''}: ${reason}`, now);
    return rows[0];
  });
}

// ---------------------------------------------------------------- varredura automática de SLA

const AUTO_CLOSE_DAYS = Number(process.env.HELPDESK_AUTO_CLOSE_DAYS || 3);

/**
 * Percorre os chamados em aberto e aplica: alerta de vencimento, violação de resposta,
 * violação de solução com escalonamento automático e fechamento automático de resolvidos.
 * Retorna um resumo do que foi feito (útil para testes e logs).
 */
export async function runSlaSweep(db, now = new Date()) {
  const summary = { alertas: 0, respostas_violadas: 0, violacoes: 0, escalonados: 0, fechados: 0 };
  const policies = await getPolicies(db);
  const admins = await adminIds(db);
  const { rows: open } = await db.query(
    "SELECT * FROM tickets WHERE status IN ('novo','em_atendimento') AND paused_since IS NULL",
  );

  for (const t of open) {
    const state = slaState(t, policies[t.priority], now);
    await db.tx(async (q) => {
      const watchers = t.assignee_id ? [t.assignee_id] : await teamMemberIds(q, t.team_id);

      if (!t.first_response_at && !t.response_breached && new Date(now) > new Date(t.response_due_at)) {
        await q.query('UPDATE tickets SET response_breached = TRUE WHERE id = $1', [t.id]);
        await logEvent(q, t.id, null, 'sla_resposta_violado', {}, now);
        await notify(q, watchers, t.id, 'sla_resposta', `${code(t.number)} passou do prazo de primeira resposta`, now);
        summary.respostas_violadas++;
      }

      if (state.status === 'em_risco' && !t.sla_warned) {
        await q.query('UPDATE tickets SET sla_warned = TRUE WHERE id = $1', [t.id]);
        await logEvent(q, t.id, null, 'sla_alerta', { remaining_minutes: state.remaining_minutes }, now);
        await notify(q, watchers, t.id, 'sla_alerta',
          `${code(t.number)} vence em ${formatMinutes(state.remaining_minutes)} — ${t.title}`, now);
        summary.alertas++;
      }

      if (state.status === 'violado' && !t.resolution_breached) {
        summary.violacoes++;
        const set = { resolution_breached: true, sla_warned: true, escalation_level: t.escalation_level + 1 };
        let toTeam = null;
        if (t.team_id) {
          const { rows } = await q.query(
            'SELECT e.id, e.name FROM teams t JOIN teams e ON e.id = t.escalation_team_id WHERE t.id = $1', [t.team_id]);
          if (rows[0] && ['critica', 'alta'].includes(t.priority)) {
            toTeam = rows[0];
            set.team_id = toTeam.id;
            set.assignee_id = null;
          }
        }
        const cols = Object.keys(set);
        await q.query(`UPDATE tickets SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`,
          [t.id, ...cols.map((c) => set[c])]);
        await logEvent(q, t.id, null, 'escalonado',
          { level: set.escalation_level, to_team: toTeam?.name || null, reason: 'SLA de solução violado', mode: 'automatico' }, now);
        const targets = [...watchers, ...admins, ...(toTeam ? await teamMemberIds(q, toTeam.id) : [])];
        await notify(q, targets, t.id, 'sla_violado',
          `${code(t.number)} violou o SLA de solução e foi escalonado${toTeam ? ` para ${toTeam.name}` : ''}`, now);
        summary.escalonados++;
      }
    });
  }

  const limit = new Date(new Date(now).getTime() - AUTO_CLOSE_DAYS * 86400_000);
  const { rows: toClose } = await db.query(
    "UPDATE tickets SET status = 'fechado', closed_at = $1, updated_at = $1 WHERE status = 'resolvido' AND resolved_at < $2 RETURNING id",
    [now, limit],
  );
  for (const r of toClose) await logEvent(db, r.id, null, 'status', { from: 'resolvido', to: 'fechado', by: 'fechamento automático' }, now);
  summary.fechados = toClose.length;
  return summary;
}

export function formatMinutes(min) {
  const m = Math.abs(Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
  return `${Math.floor(h / 24)} dias`;
}
