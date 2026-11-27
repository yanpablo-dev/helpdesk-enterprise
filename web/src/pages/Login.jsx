import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ROLE, initials } from '../util.js';

const ROLE_INFO = {
  solicitante: 'Abre chamados, acompanha o andamento, conversa com a TI e avalia o atendimento.',
  tecnico: 'Atende as filas, assume chamados, registra notas internas, escalona e resolve.',
  admin: 'Vê todos os indicadores e configura usuários, filas, categorias e prazos de SLA.',
};

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(null);

  useEffect(() => { api('/auth/demo-accounts').then(setDemo).catch(() => setDemo(null)); }, []);

  async function submit(e, creds) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api('/auth/login', { method: 'POST', body: creds || { email, password } });
      await onLogin(r.token, r.user);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const order = ['solicitante', 'tecnico', 'admin'];
  const accounts = (demo?.accounts || []).sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));

  return (
    <div className="login">
      <section className="login-hero">
        <div className="row" style={{ gap: 12 }}>
          <img src="/favicon.svg" alt="" width="40" height="40" />
          <div><b style={{ color: '#fff', fontSize: 17 }}>HelpDesk Enterprise</b><div className="small" style={{ color: '#86c9ab' }}>Central de serviços de TI</div></div>
        </div>
        <div className="stack" style={{ gap: 24 }}>
          <h1>Chamados, SLA e indicadores de suporte em um só lugar.</h1>
          <ul>
            <li><span className="tick">✓</span><span><b>Prioridade pela matriz impacto × urgência</b> e prazos de resposta e solução por SLA.</span></li>
            <li><span className="tick">✓</span><span><b>Alertas de vencimento e escalonamento automático</b> para a fila de nível 2.</span></li>
            <li><span className="tick">✓</span><span><b>Base de conhecimento</b> sugerida enquanto o usuário descreve o problema.</span></li>
            <li><span className="tick">✓</span><span><b>Painel com MTTR, MTTA, cumprimento de SLA e satisfação</b>.</span></li>
          </ul>
        </div>
        <div className="small" style={{ color: '#86c9ab' }}>Projeto de portfólio · React, Node.js e PostgreSQL</div>
      </section>

      <section className="login-form">
        <div className="login-box">
          <div>
            <h1>Entrar</h1>
            <p className="muted" style={{ margin: '6px 0 0' }}>Use seu e-mail corporativo.</p>
          </div>
          {error && <div className="alert alert-error">{error}</div>}
          <form className="stack" onSubmit={submit}>
            <label className="field"><span>E-mail</span>
              <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label className="field"><span>Senha</span>
              <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
          </form>

          {demo?.demo && accounts.length > 0 && (
            <div className="stack" style={{ gap: 10, marginTop: 8 }}>
              <div className="row between">
                <h3>Entrar com um perfil de demonstração</h3>
                <span className="badge b-warn">dados fictícios</span>
              </div>
              <div className="demo-accounts">
                {accounts.map((a) => (
                  <button key={a.email} type="button" className="demo-acc" disabled={busy}
                    onClick={() => submit(null, { email: a.email, password: demo.password })}>
                    <span className="avatar">{initials(a.name)}</span>
                    <span style={{ flex: 1 }}>
                      <b>{ROLE[a.role]}</b> <span className="muted small">· {a.name}</span>
                      <div className="small muted" style={{ marginTop: 2 }}>{ROLE_INFO[a.role]}</div>
                    </span>
                  </button>
                ))}
              </div>
              <p className="small muted" style={{ margin: 0 }}>Senha de todas as contas demonstrativas: <b className="mono">{demo.password}</b></p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
