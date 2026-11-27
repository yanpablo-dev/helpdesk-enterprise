import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { fmtDate, fmtRelative, initials } from '../util.js';
import { PriorityBadge, SlaBadge, StatusBadge, DemoTag } from '../components/Badges.jsx';
import { BarList } from '../components/Charts.jsx';
import Icon from '../components/Icon.jsx';

// Histórico completo de um solicitante (visível para técnicos e administradores).
export default function Requester() {
  const { id } = useParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => { api(`/requesters/${id}`).then(setD).catch((e) => setError(e.message)); }, [id]);
  if (error) return <div className="alert alert-error">{error}</div>;
  if (!d) return <div className="spinner" />;
  const { user: u, stats } = d;

  return (
    <>
      <div className="row"><button className="btn btn-sm btn-ghost" onClick={() => navigate(-1)}><Icon name="back" />Voltar</button></div>
      <div className="card card-pad row" style={{ gap: 16 }}>
        <span className="avatar lg">{initials(u.name)}</span>
        <div style={{ flex: 1 }}>
          <div className="row"><h1>{u.name}</h1>{u.is_demo && <DemoTag />}</div>
          <div className="muted">{u.department} · {u.email} · {u.phone}</div>
          <div className="small muted">Cadastrado em {fmtDate(u.created_at, false)}</div>
        </div>
        <Link className="btn" to={`/chamados?requester_id=${u.id}`}>Ver na lista</Link>
      </div>

      <div className="grid grid-kpi">
        <div className="card kpi"><span className="label">Chamados</span><span className="value">{stats.total}</span></div>
        <div className="card kpi"><span className="label">Em aberto</span><span className="value">{stats.abertos}</span></div>
        <div className="card kpi"><span className="label">Reabertos</span><span className="value">{stats.reabertos}</span><span className="hint">indica soluções que não resolveram</span></div>
        <div className="card kpi"><span className="label">Satisfação média</span><span className="value">{stats.csat === null ? '—' : stats.csat.toFixed(1).replace('.', ',')}</span></div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="card-head"><h2>Histórico de chamados</h2></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Chamado</th><th>Prioridade</th><th>Status</th><th>SLA</th><th className="hide-sm">Aberto</th></tr></thead>
              <tbody>
                {d.tickets.map((t) => (
                  <tr key={t.id} className="click" onClick={() => navigate(`/chamados/${t.id}`)}>
                    <td><div className="t-title"><span className="mono muted" style={{ fontWeight: 500 }}>{t.code}</span> {t.title}</div>
                      <div className="t-sub">{t.category_name || 'Sem categoria'}{t.assignee_name && ` · ${t.assignee_name}`}</div></td>
                    <td><PriorityBadge priority={t.priority} /></td>
                    <td><StatusBadge status={t.status} /></td>
                    <td><SlaBadge sla={t.sla} /></td>
                    <td className="hide-sm small muted">{fmtRelative(t.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Assuntos mais frequentes</h2></div>
          <div className="card-pad">
            {stats.categorias.length ? <BarList items={stats.categorias} label={(c) => c.nome} value={(c) => c.total} />
              : <p className="muted">Sem chamados.</p>}
          </div>
        </div>
      </div>
    </>
  );
}
