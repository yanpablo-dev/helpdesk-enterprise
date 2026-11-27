import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtRelative } from '../util.js';
import { SlaBadge, StatusBadge } from '../components/Badges.jsx';
import Icon from '../components/Icon.jsx';

// Página inicial do solicitante: chamados em andamento, pendências e autoatendimento.
export default function Home() {
  const { user } = useApp();
  const [tickets, setTickets] = useState(null);
  const [articles, setArticles] = useState([]);
  const [pending, setPending] = useState([]);
  const [q, setQ] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    api('/tickets?status=abertos&limit=20').then((r) => setTickets(r.items)).catch(() => setTickets([]));
    api('/tickets?status=resolvido&limit=20').then((r) => setPending(r.items)).catch(() => {});
    api('/kb?limit=6').then(setArticles).catch(() => {});
  }, []);

  const waiting = (tickets || []).filter((t) => t.status === 'aguardando_solicitante');

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Olá, {user.name.split(' ')[0]}!</h1>
          <p>Como a TI pode ajudar hoje?</p>
        </div>
        <Link to="/chamados/novo" className="btn btn-primary"><Icon name="plus" />Abrir chamado</Link>
      </div>

      <form className="card card-pad row" onSubmit={(e) => { e.preventDefault(); navigate(`/conhecimento?q=${encodeURIComponent(q)}`); }}>
        <Icon name="search" />
        <input className="input" style={{ flex: 1, minWidth: 200 }} value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Procure uma solução: senha, VPN, impressora, Outlook…" aria-label="Buscar na base de conhecimento" />
        <button className="btn">Buscar</button>
      </form>

      {(waiting.length > 0 || pending.length > 0) && (
        <div className="card card-pad stack">
          <h2>Precisam da sua atenção</h2>
          {waiting.map((t) => (
            <Link key={t.id} to={`/chamados/${t.id}`} className="row between" style={{ color: 'var(--text)' }}>
              <span><span className="mono muted">{t.code}</span> <b>{t.title}</b></span>
              <span className="badge b-warn">A TI aguarda sua resposta</span>
            </Link>
          ))}
          {pending.map((t) => (
            <Link key={t.id} to={`/chamados/${t.id}`} className="row between" style={{ color: 'var(--text)' }}>
              <span><span className="mono muted">{t.code}</span> <b>{t.title}</b></span>
              <span className="badge b-good">{t.satisfaction ? 'Confirme o encerramento' : 'Resolvido — avalie o atendimento'}</span>
            </Link>
          ))}
        </div>
      )}

      <div className="grid grid-2">
        <div className="card">
          <div className="card-head"><h2>Meus chamados em andamento</h2><Link to="/chamados" className="small">Ver todos →</Link></div>
          {!tickets ? <div className="spinner" /> : tickets.length === 0 ? (
            <div className="empty">Nenhum chamado em aberto.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <tbody>
                  {tickets.map((t) => (
                    <tr key={t.id} className="click" onClick={() => navigate(`/chamados/${t.id}`)}>
                      <td>
                        <div className="t-title"><span className="mono muted" style={{ fontWeight: 500 }}>{t.code}</span> {t.title}</div>
                        <div className="t-sub">Aberto {fmtRelative(t.created_at)} · {t.assignee_name ? `com ${t.assignee_name}` : 'aguardando técnico'}</div>
                      </td>
                      <td><StatusBadge status={t.status} /></td>
                      <td className="hide-sm"><SlaBadge sla={t.sla} detail /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="card">
          <div className="card-head"><h2>Artigos mais lidos</h2><Link to="/conhecimento" className="small">Base completa →</Link></div>
          <div className="card-pad stack" style={{ gap: 10 }}>
            {articles.map((a) => (
              <Link key={a.id} to={`/conhecimento/${a.id}`}>
                <b>{a.title}</b>
                <div className="small muted">{a.summary}</div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
