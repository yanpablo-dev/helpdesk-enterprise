// Indicadores operacionais: volume, MTTR, MTTA, cumprimento de SLA, backlog e satisfação.
import { getPolicies } from './tickets.js';
import { slaState } from './sla.js';

const NET_MINUTES = 'GREATEST(0, EXTRACT(EPOCH FROM (t.resolved_at - t.created_at)) / 60 - t.paused_minutes)';

export async function dashboard(db, { days = 30, teamId = null, now = new Date() } = {}) {
  days = [7, 30, 90, 180].includes(Number(days)) ? Number(days) : 30;
  const since = new Date(new Date(now).getTime() - days * 86400_000);
  const params = [since, teamId ? Number(teamId) : null];
  const teamFilter = '($2::int IS NULL OR t.team_id = $2::int)';

  const one = async (sql) => (await db.query(sql, params)).rows[0];
  const all = async (sql) => (await db.query(sql, params)).rows;

  const totals = await one(`
    SELECT
      COUNT(*) FILTER (WHERE t.created_at >= $1)::int                                    AS abertos,
      COUNT(*) FILTER (WHERE t.resolved_at >= $1)::int                                   AS resolvidos,
      COUNT(*) FILTER (WHERE t.resolved_at >= $1 AND NOT t.resolution_breached)::int     AS resolvidos_no_prazo,
      COUNT(*) FILTER (WHERE t.first_response_at >= $1)::int                             AS respondidos,
      COUNT(*) FILTER (WHERE t.first_response_at >= $1 AND t.first_response_at <= t.response_due_at)::int AS respondidos_no_prazo,
      AVG(${NET_MINUTES}) FILTER (WHERE t.resolved_at >= $1)::float8                     AS mttr_min,
      AVG(EXTRACT(EPOCH FROM (t.first_response_at - t.created_at)) / 60)
        FILTER (WHERE t.first_response_at >= $1)::float8                                 AS mtta_min,
      AVG(t.satisfaction) FILTER (WHERE t.resolved_at >= $1 AND t.satisfaction IS NOT NULL)::float8 AS csat,
      COUNT(t.satisfaction) FILTER (WHERE t.resolved_at >= $1)::int                      AS avaliacoes,
      COUNT(*) FILTER (WHERE t.status IN ('novo','em_atendimento','aguardando_solicitante'))::int AS backlog,
      COUNT(*) FILTER (WHERE t.status = 'novo' AND t.assignee_id IS NULL)::int           AS sem_responsavel,
      COUNT(*) FILTER (WHERE t.created_at >= $1 AND t.escalation_level > 0)::int         AS escalonados
    FROM tickets t WHERE ${teamFilter}`);

  // série diária de abertos × resolvidos
  const daily = await all(`
    WITH d AS (
      SELECT generate_series(date_trunc('day', $1::timestamptz), date_trunc('day', now()), interval '1 day') AS dia
    )
    SELECT to_char(d.dia, 'YYYY-MM-DD') AS dia,
      (SELECT COUNT(*) FROM tickets t WHERE ${teamFilter} AND date_trunc('day', t.created_at) = d.dia)::int AS abertos,
      (SELECT COUNT(*) FROM tickets t WHERE ${teamFilter} AND date_trunc('day', t.resolved_at) = d.dia)::int AS resolvidos
    FROM d ORDER BY d.dia`);

  const byPriority = await all(`
    SELECT t.priority,
      COUNT(*) FILTER (WHERE t.created_at >= $1)::int AS abertos,
      COUNT(*) FILTER (WHERE t.status IN ('novo','em_atendimento','aguardando_solicitante'))::int AS backlog,
      AVG(${NET_MINUTES}) FILTER (WHERE t.resolved_at >= $1)::float8 AS mttr_min,
      COUNT(*) FILTER (WHERE t.resolved_at >= $1)::int AS resolvidos,
      COUNT(*) FILTER (WHERE t.resolved_at >= $1 AND NOT t.resolution_breached)::int AS no_prazo
    FROM tickets t WHERE ${teamFilter} GROUP BY t.priority`);

  const byCategory = await all(`
    SELECT COALESCE(c.name, 'Sem categoria') AS categoria, COUNT(*)::int AS total
    FROM tickets t LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.created_at >= $1 AND ${teamFilter}
    GROUP BY 1 ORDER BY total DESC LIMIT 8`);

  const byStatus = await all(`
    SELECT t.status, COUNT(*)::int AS total FROM tickets t
    WHERE ${teamFilter} AND (t.created_at >= $1 OR t.status IN ('novo','em_atendimento','aguardando_solicitante'))
    GROUP BY t.status`);

  const byTeam = await all(`
    SELECT tm.id, tm.name AS fila,
      COUNT(t.id) FILTER (WHERE t.status IN ('novo','em_atendimento','aguardando_solicitante'))::int AS backlog,
      COUNT(t.id) FILTER (WHERE t.created_at >= $1)::int AS abertos,
      COUNT(t.id) FILTER (WHERE t.resolved_at >= $1)::int AS resolvidos,
      COUNT(t.id) FILTER (WHERE t.resolved_at >= $1 AND NOT t.resolution_breached)::int AS no_prazo
    FROM teams tm LEFT JOIN tickets t ON t.team_id = tm.id
    WHERE ($2::int IS NULL OR tm.id = $2::int)
    GROUP BY tm.id, tm.name ORDER BY tm.name`);

  const technicians = await all(`
    SELECT u.id, u.name,
      COUNT(t.id) FILTER (WHERE t.resolved_at >= $1)::int AS resolvidos,
      COUNT(t.id) FILTER (WHERE t.resolved_at >= $1 AND NOT t.resolution_breached)::int AS no_prazo,
      COUNT(t.id) FILTER (WHERE t.status IN ('novo','em_atendimento','aguardando_solicitante'))::int AS em_aberto,
      AVG(${NET_MINUTES}) FILTER (WHERE t.resolved_at >= $1)::float8 AS mttr_min,
      AVG(t.satisfaction) FILTER (WHERE t.resolved_at >= $1)::float8 AS csat
    FROM users u LEFT JOIN tickets t ON t.assignee_id = u.id AND ${teamFilter}
    WHERE u.role IN ('tecnico','admin') AND u.active
    GROUP BY u.id, u.name
    HAVING COUNT(t.id) > 0
    ORDER BY resolvidos DESC, u.name LIMIT 10`);

  // situação do SLA dos chamados abertos (calculada com as mesmas regras da API)
  const policies = await getPolicies(db);
  const { rows: open } = await db.query(
    `SELECT t.*, u.name AS requester_name FROM tickets t JOIN users u ON u.id = t.requester_id
     WHERE t.status IN ('novo','em_atendimento','aguardando_solicitante') AND ${teamFilter}
       AND $1::timestamptz IS NOT NULL`, params);
  const slaOpen = { no_prazo: 0, em_risco: 0, violado: 0, pausado: 0 };
  const atRisk = [];
  for (const t of open) {
    const s = slaState(t, policies[t.priority], now);
    slaOpen[s.status] = (slaOpen[s.status] || 0) + 1;
    if (s.status === 'em_risco' || s.status === 'violado') {
      atRisk.push({ id: t.id, code: `HD-${t.number}`, title: t.title, priority: t.priority,
        requester_name: t.requester_name, sla: s });
    }
  }
  atRisk.sort((a, b) => a.sla.remaining_minutes - b.sla.remaining_minutes);

  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  return {
    period_days: days,
    generated_at: new Date(now).toISOString(),
    kpis: {
      abertos: totals.abertos,
      resolvidos: totals.resolvidos,
      backlog: totals.backlog,
      sem_responsavel: totals.sem_responsavel,
      escalonados: totals.escalonados,
      mttr_min: totals.mttr_min === null ? null : Math.round(totals.mttr_min),
      mtta_min: totals.mtta_min === null ? null : Math.round(totals.mtta_min),
      sla_solucao_pct: pct(totals.resolvidos_no_prazo, totals.resolvidos),
      sla_resposta_pct: pct(totals.respondidos_no_prazo, totals.respondidos),
      csat: totals.csat === null ? null : Math.round(totals.csat * 10) / 10,
      avaliacoes: totals.avaliacoes,
    },
    sla_abertos: slaOpen,
    em_risco: atRisk.slice(0, 8),
    diario: daily,
    por_prioridade: ['critica', 'alta', 'media', 'baixa'].map((p) => {
      const r = byPriority.find((x) => x.priority === p) || { abertos: 0, backlog: 0, mttr_min: null, resolvidos: 0, no_prazo: 0 };
      return { priority: p, abertos: r.abertos, backlog: r.backlog,
        mttr_min: r.mttr_min === null ? null : Math.round(r.mttr_min),
        meta_min: policies[p].resolution_minutes, sla_pct: pct(r.no_prazo, r.resolvidos) };
    }),
    por_categoria: byCategory,
    por_status: byStatus,
    por_fila: byTeam.map((r) => ({ ...r, sla_pct: pct(r.no_prazo, r.resolvidos) })),
    tecnicos: technicians.map((r) => ({ ...r, mttr_min: r.mttr_min === null ? null : Math.round(r.mttr_min),
      csat: r.csat === null ? null : Math.round(r.csat * 10) / 10, sla_pct: pct(r.no_prazo, r.resolvidos) })),
  };
}
