import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { PRIORITY, ROLE, fmtDuration } from '../util.js';
import { DemoTag } from '../components/Badges.jsx';
import Icon from '../components/Icon.jsx';

export default function Admin() {
  const [tab, setTab] = useState('usuarios');
  const tabs = { usuarios: 'Usuários', filas: 'Filas', categorias: 'Categorias', sla: 'Políticas de SLA' };
  return (
    <>
      <div className="page-head"><div><h1>Configurações</h1><p>Usuários e perfis, filas de atendimento, categorias e prazos de SLA.</p></div></div>
      <div className="card">
        <div className="tabs" role="tablist">
          {Object.entries(tabs).map(([k, v]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{v}</button>)}
        </div>
        {tab === 'usuarios' && <Users />}
        {tab === 'filas' && <Teams />}
        {tab === 'categorias' && <Categories />}
        {tab === 'sla' && <Sla />}
      </div>
    </>
  );
}

function useFlash() {
  const [msg, setMsg] = useState(null);
  const show = (text, ok = true) => { setMsg({ text, ok }); if (ok) setTimeout(() => setMsg(null), 3000); };
  const node = msg && <div className={`alert ${msg.ok ? 'alert-ok' : 'alert-error'}`} style={{ margin: '14px 16px 0' }}>{msg.text}</div>;
  return [node, show];
}

function Users() {
  const { meta, user: me, loadMeta } = useApp();
  const [users, setUsers] = useState(null);
  const [role, setRole] = useState('');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const [flash, show] = useFlash();

  const load = () => api(`/users?${new URLSearchParams({ ...(role ? { role } : {}), ...(q ? { q } : {}) })}`).then(setUsers);
  useEffect(() => { load(); }, [role, q]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(u) {
    try {
      const body = { ...u, team_ids: u.role === 'solicitante' ? [] : u.team_ids };
      if (!body.password) delete body.password;
      if (u.id) await api(`/users/${u.id}`, { method: 'PATCH', body });
      else await api('/users', { method: 'POST', body });
      setEdit(null);
      show(u.id ? 'Usuário atualizado.' : 'Usuário criado.');
      load();
      loadMeta();
    } catch (e) {
      show(e.message, false);
    }
  }

  return (
    <>
      {flash}
      <div className="filters">
        <input className="input" placeholder="Buscar por nome, e-mail ou setor" onKeyDown={(e) => e.key === 'Enter' && setQ(e.target.value)} />
        <select className="select" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">Todos os perfis</option>
          {Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <span style={{ flex: 1 }} />
        <button className="btn btn-primary" onClick={() => setEdit({ name: '', email: '', role: 'solicitante', department: '', phone: '', password: '', team_ids: [] })}>
          <Icon name="plus" />Novo usuário
        </button>
      </div>
      {edit && <UserForm u={edit} teams={meta.teams} self={edit.id === me.id} onCancel={() => setEdit(null)} onSave={save} />}
      {!users ? <div className="spinner" /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Nome</th><th>Perfil</th><th className="hide-sm">Setor</th><th className="hide-sm">Filas</th><th className="num">Fila atual</th><th>Situação</th><th /></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td><div className="t-title">{u.name} {u.is_demo && <DemoTag />}</div><div className="t-sub">{u.email}</div></td>
                  <td><span className={`badge ${u.role === 'admin' ? 'b-crit' : u.role === 'tecnico' ? 'b-accent' : ''}`}>{ROLE[u.role]}</span></td>
                  <td className="hide-sm">{u.department}</td>
                  <td className="hide-sm small">{u.team_ids.map((id) => meta.teams.find((t) => t.id === id)?.name).join(', ') || '—'}</td>
                  <td className="num">{u.role === 'solicitante' ? '—' : u.fila_atual}</td>
                  <td>{u.active ? <span className="badge b-good">Ativo</span> : <span className="badge">Inativo</span>}</td>
                  <td><button className="btn btn-sm" onClick={() => setEdit({ ...u, password: '' })}>Editar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function UserForm({ u, teams, self, onSave, onCancel }) {
  const [f, setF] = useState(u);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const toggleTeam = (id) => setF({ ...f, team_ids: f.team_ids.includes(id) ? f.team_ids.filter((x) => x !== id) : [...f.team_ids, id] });
  return (
    <form className="card-pad stack" style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-2)' }}
      onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <h3>{u.id ? `Editar ${u.name}` : 'Novo usuário'}</h3>
      <div className="grid grid-2e">
        <label className="field"><span>Nome</span><input className="input" value={f.name} onChange={set('name')} required /></label>
        <label className="field"><span>E-mail</span><input className="input" type="email" value={f.email} onChange={set('email')} required /></label>
        <label className="field"><span>Perfil</span>
          <select className="select" value={f.role} onChange={set('role')} disabled={self}>
            {Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></label>
        <label className="field"><span>Setor</span><input className="input" value={f.department} onChange={set('department')} /></label>
        <label className="field"><span>Telefone</span><input className="input" value={f.phone} onChange={set('phone')} /></label>
        <label className="field"><span>{u.id ? 'Nova senha (opcional)' : 'Senha'}</span>
          <input className="input" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} minLength={8} required={!u.id} /></label>
      </div>
      {f.role !== 'solicitante' && (
        <div className="field"><span>Filas que atende</span>
          <div className="chips">{teams.map((t) => (
            <button type="button" key={t.id} className={`chip${f.team_ids.includes(t.id) ? ' on' : ''}`} onClick={() => toggleTeam(t.id)}>{t.name}</button>
          ))}</div></div>
      )}
      {u.id && !self && <label className="checkbox"><input type="checkbox" checked={f.active} onChange={set('active')} />Usuário ativo</label>}
      <div className="row"><button className="btn btn-primary">Salvar</button><button type="button" className="btn btn-ghost" onClick={onCancel}>Cancelar</button></div>
    </form>
  );
}

function Teams() {
  const { meta, loadMeta } = useApp();
  const [flash, show] = useFlash();
  const [name, setName] = useState('');
  async function update(t, changes) {
    try {
      await api(`/teams/${t.id}`, { method: 'PATCH', body: { name: t.name, description: t.description, escalation_team_id: t.escalation_team_id, ...changes } });
      show('Fila atualizada.');
      loadMeta();
    } catch (e) { show(e.message, false); }
  }
  async function create(e) {
    e.preventDefault();
    try { await api('/teams', { method: 'POST', body: { name } }); setName(''); show('Fila criada.'); loadMeta(); } catch (err) { show(err.message, false); }
  }
  return (
    <>
      {flash}
      <form className="filters" onSubmit={create}>
        <input className="input" placeholder="Nome da nova fila" value={name} onChange={(e) => setName(e.target.value)} required />
        <button className="btn btn-primary"><Icon name="plus" />Criar fila</button>
      </form>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Fila</th><th className="num">Técnicos</th><th>Escalona para</th></tr></thead>
          <tbody>
            {meta.teams.map((t) => (
              <tr key={t.id}>
                <td><div className="t-title">{t.name}</div><div className="t-sub">{t.description}</div></td>
                <td className="num">{t.members.length}</td>
                <td>
                  <select className="select" value={t.escalation_team_id || ''} onChange={(e) => update(t, { escalation_team_id: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">Sem escalonamento funcional</option>
                    {meta.teams.filter((x) => x.id !== t.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ padding: '0 16px 16px' }}>Quando um chamado crítico ou alto viola o SLA, ele é movido automaticamente para a fila de escalonamento.</p>
    </>
  );
}

function Categories() {
  const { meta, loadMeta } = useApp();
  const [flash, show] = useFlash();
  const [f, setF] = useState({ name: '', default_team_id: '', ticket_type: 'incidente' });
  async function update(c, changes) {
    try {
      await api(`/categories/${c.id}`, { method: 'PATCH', body: { default_team_id: c.default_team_id, ...changes } });
      show('Categoria atualizada.');
      loadMeta();
    } catch (e) { show(e.message, false); }
  }
  async function create(e) {
    e.preventDefault();
    try {
      await api('/categories', { method: 'POST', body: { ...f, default_team_id: f.default_team_id || null } });
      setF({ name: '', default_team_id: '', ticket_type: 'incidente' });
      show('Categoria criada.');
      loadMeta();
    } catch (err) { show(err.message, false); }
  }
  return (
    <>
      {flash}
      <form className="filters" onSubmit={create}>
        <input className="input" placeholder="Nova categoria" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        <select className="select" value={f.default_team_id} onChange={(e) => setF({ ...f, default_team_id: e.target.value })}>
          <option value="">Fila padrão</option>
          {meta.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <select className="select" value={f.ticket_type} onChange={(e) => setF({ ...f, ticket_type: e.target.value })}>
          <option value="incidente">Incidente</option><option value="requisicao">Requisição</option>
        </select>
        <button className="btn btn-primary"><Icon name="plus" />Criar</button>
      </form>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Categoria</th><th>Tipo</th><th>Fila padrão</th><th>Situação</th></tr></thead>
          <tbody>
            {meta.categories.map((c) => (
              <tr key={c.id}>
                <td className="t-title">{c.name}</td>
                <td>{c.ticket_type === 'requisicao' ? 'Requisição' : 'Incidente'}</td>
                <td>
                  <select className="select" value={c.default_team_id || ''} onChange={(e) => update(c, { default_team_id: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">Sem fila</option>
                    {meta.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </td>
                <td><label className="checkbox"><input type="checkbox" checked={c.active} onChange={(e) => update(c, { active: e.target.checked })} />Ativa</label></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Sla() {
  const { meta, loadMeta } = useApp();
  const [flash, show] = useFlash();
  const [rows, setRows] = useState(meta.sla);
  const set = (p, k, v) => setRows(rows.map((r) => (r.priority === p ? { ...r, [k]: v } : r)));
  async function save(r) {
    try {
      await api(`/sla/${r.priority}`, { method: 'PUT', body: r });
      show(`SLA da prioridade ${PRIORITY[r.priority]} salvo. Vale para chamados novos ou com prioridade alterada.`);
      loadMeta();
    } catch (e) { show(e.message, false); }
  }
  return (
    <>
      {flash}
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Prioridade</th><th>1ª resposta (min)</th><th>Solução (min)</th><th>Alerta em</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.priority}>
                <td className="t-title">{PRIORITY[r.priority]}</td>
                <td><input className="input" type="number" min="1" style={{ width: 110 }} value={r.response_minutes} onChange={(e) => set(r.priority, 'response_minutes', Number(e.target.value))} />
                  <div className="t-sub">{fmtDuration(r.response_minutes)}</div></td>
                <td><input className="input" type="number" min="1" style={{ width: 110 }} value={r.resolution_minutes} onChange={(e) => set(r.priority, 'resolution_minutes', Number(e.target.value))} />
                  <div className="t-sub">{fmtDuration(r.resolution_minutes)}</div></td>
                <td><input className="input" type="number" min="1" max="99" style={{ width: 80 }} value={r.warn_percent} onChange={(e) => set(r.priority, 'warn_percent', Number(e.target.value))} />
                  <div className="t-sub">% do prazo</div></td>
                <td><button className="btn btn-sm btn-primary" onClick={() => save(r)}>Salvar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ padding: '0 16px 16px' }}>Prazos em minutos corridos (24×7). O tempo em "Aguardando solicitante" não conta.</p>
    </>
  );
}
