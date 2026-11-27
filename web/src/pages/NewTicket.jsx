import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { IMPACT, URGENCY, PRIORITY, priorityFrom, fmtDuration } from '../util.js';
import { PriorityBadge } from '../components/Badges.jsx';

export default function NewTicket() {
  const { meta, staff } = useApp();
  const navigate = useNavigate();
  const [form, setForm] = useState({ title: '', description: '', category_id: '', impact: 'medio', urgency: 'media', requester_id: '' });
  const [suggestions, setSuggestions] = useState([]);
  const [requesters, setRequesters] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const priority = priorityFrom(form.impact, form.urgency);
  const policy = meta.sla.find((s) => s.priority === priority);

  // sugestões da base de conhecimento enquanto o usuário digita (desvio de chamados)
  useEffect(() => {
    const q = `${form.title} ${form.description}`.trim();
    if (q.length < 6) { setSuggestions([]); return undefined; }
    const t = setTimeout(() => {
      api(`/kb?q=${encodeURIComponent(q)}&limit=3`).then(setSuggestions).catch(() => {});
    }, 350);
    return () => clearTimeout(t);
  }, [form.title, form.description]);

  useEffect(() => {
    if (staff) api('/users?role=solicitante').then(setRequesters).catch(() => {});
  }, [staff]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const t = await api('/tickets', { method: 'POST', body: { ...form, category_id: form.category_id || null, requester_id: form.requester_id || null } });
      navigate(`/chamados/${t.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div><h1>Abrir chamado</h1><p>Descreva o problema ou a solicitação. A prioridade é calculada pelo impacto e pela urgência.</p></div>
      </div>
      <div className="grid grid-2">
        <form className="card card-pad stack" onSubmit={submit}>
          {error && <div className="alert alert-error">{error}</div>}
          {staff && (
            <label className="field"><span>Solicitante</span>
              <select className="select" value={form.requester_id} onChange={set('requester_id')}>
                <option value="">Eu mesmo</option>
                {requesters.map((r) => <option key={r.id} value={r.id}>{r.name} — {r.department}</option>)}
              </select>
              <small>Use para registrar chamados recebidos por telefone ou e-mail.</small>
            </label>
          )}
          <label className="field"><span>Título</span>
            <input className="input" value={form.title} onChange={set('title')} placeholder="Ex.: VPN não conecta em home office" required minLength={5} />
          </label>
          <label className="field"><span>Categoria</span>
            <select className="select" value={form.category_id} onChange={set('category_id')}>
              <option value="">Não sei / outra</option>
              {meta.categories.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="field"><span>Descrição</span>
            <textarea className="textarea" value={form.description} onChange={set('description')} required minLength={10}
              placeholder="O que aconteceu, desde quando, mensagens de erro e o que você já tentou." />
          </label>
          <div className="grid grid-2e">
            <label className="field"><span>Impacto</span>
              <select className="select" value={form.impact} onChange={set('impact')}>
                {Object.entries(IMPACT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="field"><span>Urgência</span>
              <select className="select" value={form.urgency} onChange={set('urgency')}>
                {Object.entries(URGENCY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          </div>
          <div className="alert alert-info row">
            Prioridade calculada: <PriorityBadge priority={priority} />
            {policy && <span>· 1ª resposta em até {fmtDuration(policy.response_minutes)} · solução em até {fmtDuration(policy.resolution_minutes)}</span>}
          </div>
          <div className="row">
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Enviando…' : 'Abrir chamado'}</button>
            <Link to="/chamados" className="btn btn-ghost">Cancelar</Link>
          </div>
        </form>
        <div className="stack">
          {suggestions.length > 0 && (
            <div className="suggest">
              <h3>Talvez isto resolva sem abrir chamado</h3>
              {suggestions.map((k) => <Link key={k.id} to={`/conhecimento/${k.id}`} target="_blank">{k.title}</Link>)}
            </div>
          )}
          <div className="card card-pad stack">
            <h3>Matriz de prioridade</h3>
            <p className="small muted" style={{ margin: 0 }}>Impacto (linhas) × urgência (colunas)</p>
            <table className="table">
              <thead><tr><th /><th>Alta</th><th>Média</th><th>Baixa</th></tr></thead>
              <tbody>
                {['alto', 'medio', 'baixo'].map((i) => (
                  <tr key={i}><th>{i === 'medio' ? 'Médio' : i[0].toUpperCase() + i.slice(1)}</th>
                    {['alta', 'media', 'baixa'].map((u) => <td key={u} title={PRIORITY[priorityFrom(i, u)]}><PriorityBadge priority={priorityFrom(i, u)} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
