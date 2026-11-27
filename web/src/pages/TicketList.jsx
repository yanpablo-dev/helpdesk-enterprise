import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { STATUS, PRIORITY, fmtRelative } from '../util.js';
import { PriorityBadge, SlaBadge, StatusBadge } from '../components/Badges.jsx';
import Icon from '../components/Icon.jsx';

const PAGE = 25;

export default function TicketList() {
  const { meta, staff } = useApp();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const f = Object.fromEntries(params.entries());
  const page = Number(f.page || 0);

  useEffect(() => {
    const qs = new URLSearchParams({ ...f, limit: PAGE, offset: page * PAGE });
    qs.delete('page');
    setData(null);
    api(`/tickets?${qs}`).then(setData).catch((e) => setError(e.message));
  }, [params.toString()]); // eslint-disable-line react-hooks/exhaustive-deps

  function set(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    next.delete('page');
    setParams(next);
  }

  function goPage(n) {
    const next = new URLSearchParams(params);
    if (n > 0) next.set('page', String(n)); else next.delete('page');
    setParams(next);
    window.scrollTo(0, 0);
  }

  const views = staff
    ? [
      ['Todos em aberto', { status: 'abertos' }],
      ['Meus', { status: 'abertos', assignee: 'me' }],
      ['Minhas filas', { status: 'abertos', scope: 'minhas_filas' }],
      ['Sem responsável', { status: 'abertos', assignee: 'none' }],
      ['SLA em risco', { status: 'abertos', sla: 'em_risco' }],
      ['SLA violado', { status: 'abertos', sla: 'violado' }],
      ['Encerrados', { status: 'encerrados' }],
      ['Todos', {}],
    ]
    : [['Em aberto', { status: 'abertos' }], ['Encerrados', { status: 'encerrados' }], ['Todos', {}]];
  const isView = (v) => {
    const keys = ['status', 'assignee', 'scope', 'sla'];
    return keys.every((k) => (v[k] || '') === (f[k] || ''));
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{staff ? 'Chamados' : 'Meus chamados'}</h1>
          <p>{data ? `${data.total} chamado${data.total === 1 ? '' : 's'} encontrado${data.total === 1 ? '' : 's'}` : 'Carregando…'}</p>
        </div>
        <Link to="/chamados/novo" className="btn btn-primary"><Icon name="plus" />Abrir chamado</Link>
      </div>

      <div className="card">
        <div className="filters" style={{ borderBottom: 0, paddingBottom: 4 }}>
          <div className="chips">
            {views.map(([label, v]) => (
              <button key={label} className={`chip${isView(v) ? ' on' : ''}`}
                onClick={() => setParams(new URLSearchParams({ ...v, ...(f.q ? { q: f.q } : {}), ...(f.sort ? { sort: f.sort } : {}) }))}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="filters">
          <input className="input" placeholder="Buscar por número, título ou descrição" defaultValue={f.q || ''}
            onKeyDown={(e) => e.key === 'Enter' && set('q', e.target.value.trim())} style={{ minWidth: 240 }} aria-label="Buscar" />
          <select className="select" value={f.priority || ''} onChange={(e) => set('priority', e.target.value)} aria-label="Prioridade">
            <option value="">Prioridade</option>
            {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {!['abertos', 'encerrados'].includes(f.status) && (
            <select className="select" value={f.status || ''} onChange={(e) => set('status', e.target.value)} aria-label="Status">
              <option value="">Status</option>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          )}
          {staff && (
            <>
              <select className="select" value={f.team_id || ''} onChange={(e) => set('team_id', e.target.value)} aria-label="Fila">
                <option value="">Fila</option>
                {meta.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <select className="select" value={['me', 'none'].includes(f.assignee) ? '' : f.assignee || ''}
                onChange={(e) => set('assignee', e.target.value)} aria-label="Responsável">
                <option value="">Responsável</option>
                {meta.technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </>
          )}
          <select className="select" value={f.category_id || ''} onChange={(e) => set('category_id', e.target.value)} aria-label="Categoria">
            <option value="">Categoria</option>
            {meta.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="select" value={f.sort || 'recentes'} onChange={(e) => set('sort', e.target.value)} aria-label="Ordenar">
            <option value="recentes">Mais recentes</option>
            <option value="prazo">Prazo de SLA</option>
            <option value="prioridade">Prioridade</option>
            <option value="atualizados">Atualizados</option>
            <option value="antigos">Mais antigos</option>
          </select>
          {(f.q || f.priority || f.team_id || f.category_id || (f.assignee && !['me', 'none'].includes(f.assignee))) && (
            <button className="btn btn-sm btn-ghost" onClick={() => setParams(new URLSearchParams({ status: f.status || '' }))}>Limpar filtros</button>
          )}
        </div>

        {error && <div className="alert alert-error" style={{ margin: 16 }}>{error}</div>}
        {!data ? <div className="spinner" /> : data.items.length === 0 ? (
          <div className="empty">Nenhum chamado com esses filtros.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Chamado</th>
                  {staff && <th className="hide-sm">Solicitante</th>}
                  <th>Prioridade</th>
                  <th>Status</th>
                  <th>SLA</th>
                  <th className="hide-sm">{staff ? 'Fila / responsável' : 'Responsável'}</th>
                  <th className="hide-sm">Atualizado</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((t) => (
                  <tr key={t.id} className="click" onClick={() => navigate(`/chamados/${t.id}`)}>
                    <td style={{ maxWidth: 380 }}>
                      <div className="t-title"><span className="mono muted" style={{ fontWeight: 500 }}>{t.code}</span> {t.title}</div>
                      <div className="t-sub">{t.category_name || 'Sem categoria'} · {t.type === 'requisicao' ? 'Requisição' : 'Incidente'}
                        {t.escalation_level > 0 && <> · <span style={{ color: 'var(--serious)', fontWeight: 600 }}>escalonado N{t.escalation_level}</span></>}
                        {t.comment_count > 0 && <> · {t.comment_count} coment.</>}
                      </div>
                    </td>
                    {staff && <td className="hide-sm"><div>{t.requester_name}</div><div className="t-sub">{t.requester_department}</div></td>}
                    <td><PriorityBadge priority={t.priority} /></td>
                    <td><StatusBadge status={t.status} /></td>
                    <td><SlaBadge sla={t.sla} detail={['no_prazo', 'em_risco'].includes(t.sla.status) || (t.sla.status === 'violado' && !t.resolved_at)} /></td>
                    <td className="hide-sm">
                      {staff && <div className="small">{t.team_name || '—'}</div>}
                      <div className={staff ? 't-sub' : ''}>{t.assignee_name || <i>sem responsável</i>}</div>
                    </td>
                    <td className="hide-sm small muted">{fmtRelative(t.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > PAGE && (
          <div className="row between" style={{ padding: '12px 16px', borderTop: '1px solid var(--border)' }}>
            <span className="small muted">Página {page + 1} de {Math.ceil(data.total / PAGE)}</span>
            <div className="row">
              <button className="btn btn-sm" disabled={page === 0} onClick={() => goPage(page - 1)}>Anterior</button>
              <button className="btn btn-sm" disabled={(page + 1) * PAGE >= data.total} onClick={() => goPage(page + 1)}>Próxima</button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
