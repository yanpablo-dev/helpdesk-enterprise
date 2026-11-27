import { STATUS, PRIORITY, SLA, slaText } from '../util.js';

const STATUS_CLASS = {
  novo: 'b-info', em_atendimento: 'b-accent', aguardando_solicitante: 'b-warn',
  resolvido: 'b-good', fechado: '', cancelado: '',
};
const PRIORITY_CLASS = { critica: 'b-crit', alta: 'b-serious', media: 'b-warn', baixa: '' };
const SLA_CLASS = { no_prazo: 'b-good', cumprido: 'b-good', em_risco: 'b-warn', violado: 'b-crit', pausado: '' };
const SLA_ICON = { no_prazo: '●', cumprido: '✓', em_risco: '▲', violado: '✕', pausado: '❚❚' };

export const StatusBadge = ({ status }) => <span className={`badge ${STATUS_CLASS[status]}`}>{STATUS[status]}</span>;

export const PriorityBadge = ({ priority }) => (
  <span className={`badge ${PRIORITY_CLASS[priority]}`}><span className="dot" />{PRIORITY[priority]}</span>
);

export function SlaBadge({ sla, detail = false }) {
  if (!sla) return null;
  return (
    <span className={`badge ${SLA_CLASS[sla.status]}`} title={slaText(sla)}>
      <span aria-hidden="true" style={{ fontSize: 9 }}>{SLA_ICON[sla.status]}</span>
      {detail ? slaText(sla) : SLA[sla.status]}
    </span>
  );
}

export const DemoTag = () => <span className="badge b-warn" title="Registro fictício para demonstração">DEMO</span>;
