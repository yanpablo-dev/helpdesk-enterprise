import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { PRIORITY, fmtDuration } from '../util.js';
import { PriorityBadge, SlaBadge } from '../components/Badges.jsx';
import { BarList, Legend, LineChart, SlaStack } from '../components/Charts.jsx';

const SERIES = [
  { key: 'abertos', label: 'Abertos', color: 'var(--series-1)' },
  { key: 'resolvidos', label: 'Resolvidos', color: 'var(--series-2)' },
];

function pctTone(v, target) {
  if (v === null) return '';
  return v >= target ? 'var(--good)' : v >= target - 10 ? 'var(--warn)' : 'var(--crit)';
}

export default function Dashboard() {
  const { meta } = useApp();
  const [days, setDays] = useState(30);
  const [team, setTeam] = useState('');
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    setError('');
    api(`/dashboard?days=${days}${team ? `&team_id=${team}` : ''}`).then(setD).catch((e) => setError(e.message));
  }, [days, team]);

  const shortDate = (r, long) => {
    const [y, m, dd] = r.dia.split('-');
    return long ? `${dd}/${m}/${y}` : `${dd}/${m}`;
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Painel de operação</h1>
          <p>Volume, tempos e cumprimento de SLA {team ? `da fila ${meta.teams.find((t) => String(t.id) === team)?.name}` : 'de todas as filas'}.</p>
        </div>
        <div className="row">
          <select className="select" style={{ width: 'auto' }} value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Fila">
            <option value="">Todas as filas</option>
            {meta.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <div className="segmented" role="group" aria-label="Período">
            {[7, 30, 90].map((n) => <button key={n} className={days === n ? 'on' : ''} onClick={() => setDays(n)}>{n} dias</button>)}
          </div>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {!d ? <div className="spinner" /> : (
        <>
          <div className="grid grid-kpi">
            <Kpi label="Chamados abertos" value={d.kpis.abertos} hint={`${d.kpis.resolvidos} resolvidos no período`} />
            <Kpi label="Backlog atual" value={d.kpis.backlog} hint={`${d.kpis.sem_responsavel} sem responsável`} />
            <Kpi label="MTTR" value={fmtDuration(d.kpis.mttr_min)} hint="tempo médio de resolução (sem pausas)" />
            <Kpi label="MTTA" value={fmtDuration(d.kpis.mtta_min)} hint="tempo médio até a 1ª resposta" />
            <Kpi label="SLA de solução" value={d.kpis.sla_solucao_pct === null ? '—' : `${d.kpis.sla_solucao_pct}%`}
              meter={d.kpis.sla_solucao_pct} tone={pctTone(d.kpis.sla_solucao_pct, 90)} hint="meta: 90%" />
            <Kpi label="SLA de resposta" value={d.kpis.sla_resposta_pct === null ? '—' : `${d.kpis.sla_resposta_pct}%`}
              meter={d.kpis.sla_resposta_pct} tone={pctTone(d.kpis.sla_resposta_pct, 95)} hint="meta: 95%" />
            <Kpi label="Satisfação (CSAT)" value={d.kpis.csat === null ? '—' : `${d.kpis.csat.toFixed(1).replace('.', ',')} / 5`}
              hint={`${d.kpis.avaliacoes} avaliações`} />
          </div>

          <div className="grid grid-2">
            <div className="card">
              <div className="card-head">
                <div><h2>Abertos × resolvidos por dia</h2><p className="small muted">Últimos {d.period_days} dias</p></div>
                <Legend series={SERIES} />
              </div>
              <div className="card-pad"><LineChart data={d.diario} series={SERIES} xLabel={shortDate} /></div>
            </div>
            <div className="card">
              <div className="card-head"><div><h2>SLA dos chamados em aberto</h2><p className="small muted">Situação agora</p></div></div>
              <div className="card-pad stack">
                <SlaStack parts={[
                  { label: 'No prazo', value: d.sla_abertos.no_prazo, color: 'var(--good)' },
                  { label: 'Em risco', value: d.sla_abertos.em_risco, color: 'var(--warn)' },
                  { label: 'Violado', value: d.sla_abertos.violado, color: 'var(--crit)' },
                  { label: 'Pausado', value: d.sla_abertos.pausado, color: 'var(--border-strong)' },
                ]} />
                <h3 style={{ marginTop: 6 }}>Vencendo primeiro</h3>
                {d.em_risco.length === 0 && <p className="muted small" style={{ margin: 0 }}>Nenhum chamado em risco. 🎉</p>}
                {d.em_risco.map((t) => (
                  <Link key={t.id} to={`/chamados/${t.id}`} className="row between"
                    style={{ color: 'var(--text)', padding: '6px 0', borderBottom: '1px solid var(--border)', flexWrap: 'nowrap' }}>
                    <span style={{ minWidth: 0 }}>
                      <span className="mono muted small">{t.code}</span>{' '}
                      <span style={{ fontWeight: 600 }}>{t.title}</span>
                      <div className="small muted">{t.requester_name} · {PRIORITY[t.priority]}</div>
                    </span>
                    <SlaBadge sla={t.sla} detail />
                  </Link>
                ))}
                <Link to="/chamados?status=abertos&sort=prazo" className="small">Ver fila ordenada por prazo →</Link>
              </div>
            </div>
          </div>

          <div className="grid grid-2e">
            <div className="card">
              <div className="card-head"><div><h2>Desempenho por prioridade</h2><p className="small muted">MTTR comparado à meta de SLA de solução</p></div></div>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Prioridade</th><th className="num">Abertos</th><th className="num">Backlog</th><th className="num">MTTR</th><th className="num">Meta</th><th className="num">No prazo</th></tr></thead>
                  <tbody>
                    {d.por_prioridade.map((p) => (
                      <tr key={p.priority} className="click" onClick={() => navigate(`/chamados?priority=${p.priority}`)}>
                        <td><PriorityBadge priority={p.priority} /></td>
                        <td className="num">{p.abertos}</td>
                        <td className="num">{p.backlog}</td>
                        <td className="num" style={{ color: p.mttr_min > p.meta_min ? 'var(--crit)' : undefined }}>{fmtDuration(p.mttr_min)}</td>
                        <td className="num muted">{fmtDuration(p.meta_min)}</td>
                        <td className="num" style={{ color: pctTone(p.sla_pct, 90), fontWeight: 650 }}>{p.sla_pct === null ? '—' : `${p.sla_pct}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card">
              <div className="card-head"><div><h2>Chamados por categoria</h2><p className="small muted">Abertos no período</p></div></div>
              <div className="card-pad">
                {d.por_categoria.length ? <BarList items={d.por_categoria} label={(c) => c.categoria} value={(c) => c.total} />
                  : <p className="muted">Sem chamados no período.</p>}
              </div>
            </div>
          </div>

          <div className="grid grid-2e">
            <div className="card">
              <div className="card-head"><div><h2>Filas</h2><p className="small muted">Backlog atual e cumprimento de SLA no período</p></div></div>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Fila</th><th className="num">Backlog</th><th className="num">Abertos</th><th className="num">Resolvidos</th><th className="num">SLA</th></tr></thead>
                  <tbody>
                    {d.por_fila.map((f) => (
                      <tr key={f.id} className="click" onClick={() => navigate(`/chamados?status=abertos&team_id=${f.id}`)}>
                        <td className="t-title">{f.fila}</td>
                        <td className="num">{f.backlog}</td><td className="num">{f.abertos}</td><td className="num">{f.resolvidos}</td>
                        <td className="num" style={{ color: pctTone(f.sla_pct, 90), fontWeight: 650 }}>{f.sla_pct === null ? '—' : `${f.sla_pct}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card">
              <div className="card-head"><div><h2>Técnicos</h2><p className="small muted">Resolvidos no período</p></div></div>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Técnico</th><th className="num">Resolvidos</th><th className="num">MTTR</th><th className="num">SLA</th><th className="num">CSAT</th><th className="num">Em aberto</th></tr></thead>
                  <tbody>
                    {d.tecnicos.map((t) => (
                      <tr key={t.id} className="click" onClick={() => navigate(`/chamados?assignee=${t.id}`)}>
                        <td className="t-title">{t.name}</td>
                        <td className="num">{t.resolvidos}</td>
                        <td className="num">{fmtDuration(t.mttr_min)}</td>
                        <td className="num" style={{ color: pctTone(t.sla_pct, 90), fontWeight: 650 }}>{t.sla_pct === null ? '—' : `${t.sla_pct}%`}</td>
                        <td className="num">{t.csat === null ? '—' : t.csat.toFixed(1).replace('.', ',')}</td>
                        <td className="num">{t.em_aberto}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Cálculo: MTTR desconta o tempo em "Aguardando solicitante". SLA de solução = chamados resolvidos no período sem violação ÷ resolvidos.
            Atualizado em {new Date(d.generated_at).toLocaleString('pt-BR')}.
          </p>
        </>
      )}
    </>
  );
}

function Kpi({ label, value, hint, meter, tone }) {
  return (
    <div className="card kpi">
      <span className="label">{label}</span>
      <span className="value" style={{ color: tone || undefined }}>{value}</span>
      {meter !== undefined && meter !== null && <div className="meter"><i style={{ width: `${meter}%`, background: tone || undefined }} /></div>}
      <span className="hint">{hint}</span>
    </div>
  );
}
