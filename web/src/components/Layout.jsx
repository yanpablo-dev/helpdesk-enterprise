import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../App.jsx';
import { api } from '../api.js';
import { ROLE, fmtRelative, initials } from '../util.js';
import Icon from './Icon.jsx';

export default function Layout() {
  const { user, meta, logout, staff, admin } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  function search(e) {
    e.preventDefault();
    if (q.trim()) navigate(`/chamados?q=${encodeURIComponent(q.trim())}`);
  }

  function toggleTheme() {
    const root = document.documentElement;
    const dark = root.dataset.theme
      ? root.dataset.theme === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('helpdesk.theme', root.dataset.theme); } catch { /* ignora */ }
  }

  // "Chamados" fica ativo no detalhe do chamado, mas não na tela de abertura
  const link = (to, icon, label, end = false) => (
    <NavLink to={to} end={end} className={({ isActive }) => {
      const on = isActive && !(to === '/chamados' && location.pathname === '/chamados/novo');
      return `nav-link${on ? ' active' : ''}`;
    }}>
      <Icon name={icon} />{label}
    </NavLink>
  );

  return (
    <div className="app">
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <div className="brand">
          <img src="/favicon.svg" alt="" />
          <div><b>HelpDesk</b><span>Enterprise</span></div>
        </div>
        {staff ? link('/', 'dashboard', 'Painel', true) : link('/', 'home', 'Início', true)}
        {link('/chamados', 'tickets', staff ? 'Chamados' : 'Meus chamados')}
        {link('/chamados/novo', 'plus', 'Abrir chamado')}
        {link('/conhecimento', 'book', 'Base de conhecimento')}
        {admin && (
          <>
            <div className="nav-section">Administração</div>
            {link('/admin', 'settings', 'Configurações')}
          </>
        )}
        <div className="sidebar-foot">
          Perfil: <b style={{ color: '#fff' }}>{ROLE[user.role]}</b><br />
          {meta.demo && 'Ambiente de demonstração com dados fictícios.'}
        </div>
      </aside>

      <div className="main">
        {meta.demo && (
          <div className="demo-banner" role="note">
            AMBIENTE DE DEMONSTRAÇÃO — empresa, pessoas, e-mails e chamados são fictícios (domínio demo.helpdesk.local)
          </div>
        )}
        <header className="topbar">
          <button className="btn btn-ghost menu-toggle" onClick={() => setOpen(true)} aria-label="Abrir menu"><Icon name="menu" /></button>
          <form className="search" onSubmit={search}>
            <input className="input" placeholder={staff ? 'Buscar chamado por número ou texto…' : 'Buscar nos meus chamados…'}
              value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar chamados" />
          </form>
          <div className="spacer" />
          <button className="btn btn-ghost" onClick={toggleTheme} title="Alternar tema claro/escuro" aria-label="Alternar tema"><Icon name="moon" /></button>
          <Notifications />
          <div className="row hide-sm" style={{ gap: 10 }}>
            <span className="avatar">{initials(user.name)}</span>
            <div style={{ lineHeight: 1.2 }}>
              <div style={{ fontWeight: 650 }}>{user.name}</div>
              <div className="small muted">{ROLE[user.role]} · {user.department}</div>
            </div>
          </div>
          <button className="btn btn-ghost" onClick={logout} title="Sair" aria-label="Sair"><Icon name="logout" /></button>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function Notifications() {
  const [data, setData] = useState({ unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const navigate = useNavigate();

  const load = () => api('/notifications').then(setData).catch(() => {});
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  async function go(n) {
    await api('/notifications/read', { method: 'POST', body: { id: n.id } });
    setOpen(false);
    load();
    if (n.ticket_id) navigate(`/chamados/${n.ticket_id}`);
  }
  async function readAll() {
    await api('/notifications/read', { method: 'POST', body: {} });
    load();
  }
  const tone = (k) => (k.startsWith('sla') ? 'var(--crit)' : k === 'escalonado' ? 'var(--serious)' : 'var(--accent)');

  return (
    <div className="bell" ref={box} style={{ position: 'relative' }}>
      <button className="btn btn-ghost" onClick={() => setOpen(!open)} aria-label={`Notificações (${data.unread} não lidas)`}>
        <Icon name="bell" />
        {data.unread > 0 && <span className="count">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="pop card">
          <div className="row between" style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>
            <h3>Notificações</h3>
            {data.unread > 0 && <button className="btn btn-sm btn-ghost" onClick={readAll}>Marcar todas como lidas</button>}
          </div>
          {data.items.length === 0 && <div className="empty">Nenhuma notificação.</div>}
          {data.items.map((n) => (
            <div key={n.id} className={`notif${n.read ? '' : ' unread'}`} onClick={() => go(n)}>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: tone(n.kind), marginTop: 6, flex: 'none' }} />
              <div>
                <div>{n.message}</div>
                <div className="small muted">{fmtRelative(n.created_at)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
