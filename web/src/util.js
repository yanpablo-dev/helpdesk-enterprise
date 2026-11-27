export const STATUS = {
  novo: 'Novo',
  em_atendimento: 'Em atendimento',
  aguardando_solicitante: 'Aguardando solicitante',
  resolvido: 'Resolvido',
  fechado: 'Fechado',
  cancelado: 'Cancelado',
};
export const PRIORITY = { critica: 'Crítica', alta: 'Alta', media: 'Média', baixa: 'Baixa' };
export const IMPACT = { alto: 'Alto — várias pessoas ou um setor parado', medio: 'Médio — afeta meu trabalho', baixo: 'Baixo — consigo contornar' };
export const URGENCY = { alta: 'Alta — preciso agora', media: 'Média — hoje', baixa: 'Baixa — pode esperar' };
export const SLA = { no_prazo: 'No prazo', em_risco: 'Em risco', violado: 'Violado', pausado: 'Pausado', cumprido: 'Cumprido' };
export const ROLE = { solicitante: 'Solicitante', tecnico: 'Técnico', admin: 'Administrador' };

const MATRIX = {
  alto: { alta: 'critica', media: 'alta', baixa: 'media' },
  medio: { alta: 'alta', media: 'media', baixa: 'baixa' },
  baixo: { alta: 'media', media: 'baixa', baixa: 'baixa' },
};
export const priorityFrom = (i, u) => MATRIX[i]?.[u];

export function fmtDuration(min) {
  if (min === null || min === undefined) return '—';
  const m = Math.abs(Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h < 48) return r ? `${h}h ${String(r).padStart(2, '0')}min` : `${h}h`;
  const d = Math.floor(h / 24);
  const hh = h % 24;
  return hh ? `${d}d ${hh}h` : `${d}d`;
}

export function fmtDate(v, withTime = true) {
  if (!v) return '—';
  const d = new Date(v);
  return d.toLocaleString('pt-BR', withTime
    ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function fmtRelative(v) {
  const diff = (Date.now() - new Date(v).getTime()) / 60000;
  if (diff < 1) return 'agora';
  if (diff < 60) return `há ${Math.round(diff)} min`;
  if (diff < 1440) return `há ${Math.round(diff / 60)} h`;
  if (diff < 1440 * 30) return `há ${Math.round(diff / 1440)} d`;
  return fmtDate(v, false);
}

export function fmtSize(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export const initials = (name = '') => name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

export function slaText(sla) {
  if (!sla) return '';
  if (sla.status === 'pausado') return 'Relógio pausado';
  if (sla.status === 'cumprido') return 'Resolvido no prazo';
  if (sla.status === 'violado' && sla.remaining_minutes < 0) return `Vencido há ${fmtDuration(-sla.remaining_minutes)}`;
  if (sla.status === 'violado') return 'Resolvido fora do prazo';
  return `Vence em ${fmtDuration(sla.remaining_minutes)}`;
}
