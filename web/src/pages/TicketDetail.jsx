import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, downloadAttachment } from '../api.js';
import { useApp } from '../App.jsx';
import { STATUS, PRIORITY, ROLE, fmtDate, fmtDuration, fmtRelative, fmtSize, initials, slaText } from '../util.js';
import { PriorityBadge, SlaBadge, StatusBadge, DemoTag } from '../components/Badges.jsx';
import Icon from '../components/Icon.jsx';

// próximos status possíveis para a equipe (espelha as regras do servidor)
const NEXT = {
  novo: ['em_atendimento', 'aguardando_solicitante', 'resolvido', 'cancelado'],
  em_atendimento: ['aguardando_solicitante', 'resolvido', 'cancelado'],
  aguardando_solicitante: ['em_atendimento', 'resolvido', 'cancelado'],
  resolvido: ['fechado', 'em_atendimento'],
  fechado: [],
  cancelado: [],
};

function eventText(e, meta) {
  const d = e.data || {};
  const who = e.actor_name || 'Sistema';
  switch (e.kind) {
    case 'aberto': return { text: `${who} abriu o chamado (prioridade ${PRIORITY[d.priority]?.toLowerCase()})`, tone: 'accent' };
    case 'status': return { text: `${d.by && !e.actor_name ? d.by[0].toUpperCase() + d.by.slice(1) : who} mudou o status: ${STATUS[d.from]} → ${STATUS[d.to]}${d.by && e.actor_name ? ` (${d.by})` : ''}`, tone: d.to === 'resolvido' ? 'good' : '' };
    case 'atribuido': return { text: d.to ? `${who} atribuiu a ${d.to}` : `${who} removeu o responsável` };
    case 'fila': return { text: `${who} transferiu para a fila ${d.to}` };
    case 'categoria': return { text: `${who} alterou a categoria para ${meta.categories.find((c) => c.id === d.to_id)?.name || '—'}` };
    case 'prioridade': return { text: `${who} alterou a prioridade: ${PRIORITY[d.from]} → ${PRIORITY[d.to]}${d.reason ? ` — ${d.reason}` : ''}`, tone: 'warn' };
    case 'escalonado': return { text: `${d.mode === 'automatico' ? 'Escalonamento automático' : `${who} escalonou`} para o nível ${d.level}${d.to_team ? ` (fila ${d.to_team})` : ''}: ${d.reason}`, tone: 'crit' };
    case 'sla_alerta': return { text: 'Alerta de vencimento do SLA enviado à equipe', tone: 'warn' };
    case 'sla_resposta_violado': return { text: 'Prazo de primeira resposta vencido', tone: 'crit' };
    case 'reaberto': return { text: `${who} reabriu o chamado`, tone: 'warn' };
    case 'avaliado': return { text: `${who} avaliou o atendimento com ${d.rating} de 5`, tone: 'good' };
    case 'anexo': return { text: `${who} anexou ${d.filename}` };
    case 'artigo_criado': return { text: `${who} criou o artigo "${d.title}" a partir deste chamado`, tone: 'good' };
    default: return { text: `${who}: ${e.kind}` };
  }
}

export default function TicketDetail() {
  const { id } = useParams();
  const { user, meta, staff } = useApp();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [modal, setModal] = useState(null);

  const load = useCallback(() => api(`/tickets/${id}`).then(setData).catch((e) => setError(e.message)), [id]);
  useEffect(() => { setData(null); load(); }, [load]);

  async function run(fn, ok) {
    setError('');
    try {
      await fn();
      setModal(null);
      if (ok) { setFlash(ok); setTimeout(() => setFlash(''), 3500); }
      await load();
    } catch (e) {
      setError(e.message);
    }
  }
  const patch = (body, ok) => run(() => api(`/tickets/${id}`, { method: 'PATCH', body }), ok);
  const action = (name, body, ok) => run(() => api(`/tickets/${id}/actions/${name}`, { method: 'POST', body }), ok);

  if (error && !data) return <div className="alert alert-error">{error} <Link to="/chamados">Voltar</Link></div>;
  if (!data) return <div className="spinner" />;
  const t = data.ticket;
  const open = ['novo', 'em_atendimento', 'aguardando_solicitante'].includes(t.status);
  const closed = ['fechado', 'cancelado'].includes(t.status);
  const isRequester = t.requester_id === user.id;

  const items = [
    ...data.comments.map((c) => ({ type: 'comment', at: c.created_at, c })),
    ...data.events.filter((e) => e.kind !== 'anexo').map((e) => ({ type: 'event', at: e.created_at, e })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at) || (a.type === 'event' ? -1 : 1));

  function changeStatus(to) {
    if (to === 'resolvido') setModal({ kind: 'resolver' });
    else patch({ status: to }, `Status alterado para "${STATUS[to]}".`);
  }

  return (
    <>
      <div className="row" style={{ gap: 6 }}>
        <button className="btn btn-sm btn-ghost" onClick={() => navigate(-1)}><Icon name="back" />Voltar</button>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      {flash && <div className="alert alert-ok">{flash}</div>}

      <div className="detail">
        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          <div className="card ticket-head">
            <div className="row">
              <span className="mono muted">{t.code}</span>
              <StatusBadge status={t.status} />
              <PriorityBadge priority={t.priority} />
              <span className="badge">{t.type === 'requisicao' ? 'Requisição' : 'Incidente'}</span>
              {t.escalation_level > 0 && <span className="badge b-serious"><Icon name="up" size={12} />Escalonado N{t.escalation_level}</span>}
              {t.is_demo && <DemoTag />}
            </div>
            <h1>{t.title}</h1>
            <div className="small muted">
              Aberto por <b>{t.requester_name}</b> {fmtRelative(t.created_at)} ({fmtDate(t.created_at)}) via {t.channel}
            </div>
            <div className="ticket-desc">{t.description}</div>
            {t.solution && (
              <div className="alert alert-ok"><b>Solução:</b> {t.solution}</div>
            )}
            {data.attachments.length > 0 && (
              <div className="row">
                {data.attachments.map((a) => (
                  <div key={a.id} className="att" onClick={() => downloadAttachment(a).catch((e) => setError(e.message))} title="Baixar">
                    <Icon name="file" />
                    <span><b className="small">{a.filename}</b><div className="small muted">{fmtSize(a.size_bytes)} · {a.uploaded_by_name}</div></span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ações do solicitante */}
          {isRequester && t.status === 'resolvido' && (
            <div className="card card-pad stack">
              <h2>O problema foi resolvido?</h2>
              <Rating ticket={t} onRate={(rating, comment) => action('avaliar', { rating, comment }, 'Obrigado pela avaliação!')} />
              <div className="row">
                <button className="btn btn-primary" onClick={() => action('confirmar', {}, 'Chamado encerrado.')}><Icon name="check" />Sim, encerrar</button>
                <button className="btn" onClick={() => setModal({ kind: 'reabrir' })}>Não, reabrir</button>
              </div>
              <p className="small muted" style={{ margin: 0 }}>Sem resposta, o chamado é encerrado automaticamente em 3 dias.</p>
            </div>
          )}
          {isRequester && t.status === 'fechado' && !t.satisfaction && (
            <div className="card card-pad stack">
              <h2>Avalie o atendimento</h2>
              <Rating ticket={t} onRate={(rating, comment) => action('avaliar', { rating, comment }, 'Obrigado pela avaliação!')} />
            </div>
          )}

          <div className="card">
            <div className="card-head"><h2>Atividades</h2><span className="small muted">{data.comments.length} comentários</span></div>
            <div className="timeline" style={{ paddingTop: 8 }}>
              {items.map((it, i) => it.type === 'comment' ? (
                <div className="tl-item" key={`c${it.c.id}`}>
                  <div className="tl-icon"><span className="avatar">{initials(it.c.author_name)}</span></div>
                  <div className={`bubble${it.c.internal ? ' internal' : it.c.author_id === user.id ? ' mine' : ''}`}>
                    <div className="row small">
                      <b>{it.c.author_name}</b>
                      <span className="muted">{ROLE[it.c.author_role]}</span>
                      {it.c.internal && <span className="badge b-warn">Nota interna</span>}
                      <span className="muted" title={fmtDate(it.c.created_at)}>{fmtRelative(it.c.created_at)}</span>
                    </div>
                    <p>{it.c.body}</p>
                  </div>
                </div>
              ) : (
                <div className="tl-item" key={`e${it.e.id}-${i}`}>
                  <div className="tl-icon"><span className={`ev ${eventText(it.e, meta).tone || ''}`} /></div>
                  <div className="ev-text">{eventText(it.e, meta).text} <span className="muted small" title={fmtDate(it.e.created_at)}>· {fmtRelative(it.e.created_at)}</span></div>
                </div>
              ))}
            </div>
            {!closed && <Composer ticketId={t.id} staff={staff} onDone={load} onError={setError} waiting={t.status === 'aguardando_solicitante' && isRequester} />}
            {closed && <div className="composer muted small">Chamado encerrado — não recebe novos comentários.</div>}
          </div>
        </div>

        {/* coluna lateral */}
        <div className="stack" style={{ gap: 16 }}>
          <SlaCard t={t} meta={meta} />

          {staff && (
            <div className="card side-card">
              <h3>Atendimento</h3>
              {open && t.assignee_id !== user.id && (
                <button className="btn btn-primary" onClick={() => run(() => api(`/tickets/${id}/assume`, { method: 'POST' }), 'Você assumiu o chamado.')}>
                  Assumir chamado
                </button>
              )}
              {NEXT[t.status].length > 0 && (
                <label className="field"><span>Status</span>
                  <select className="select" value="" onChange={(e) => e.target.value && changeStatus(e.target.value)}>
                    <option value="">{STATUS[t.status]} — alterar para…</option>
                    {NEXT[t.status].map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}
                  </select>
                </label>
              )}
              <label className="field"><span>Responsável</span>
                <select className="select" value={t.assignee_id || ''} disabled={closed}
                  onChange={(e) => patch({ assignee_id: e.target.value || null }, 'Responsável atualizado.')}>
                  <option value="">Sem responsável</option>
                  {meta.technicians.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
              <label className="field"><span>Fila</span>
                <select className="select" value={t.team_id || ''} disabled={closed}
                  onChange={(e) => patch({ team_id: Number(e.target.value) }, 'Chamado transferido.')}>
                  {!t.team_id && <option value="">Sem fila</option>}
                  {meta.teams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
                </select>
              </label>
              <label className="field"><span>Categoria</span>
                <select className="select" value={t.category_id || ''} disabled={closed}
                  onChange={(e) => patch({ category_id: e.target.value || null }, 'Categoria atualizada.')}>
                  <option value="">Sem categoria</option>
                  {meta.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              {open && (
                <div className="row">
                  <button className="btn btn-sm" onClick={() => setModal({ kind: 'prioridade' })}>Mudar prioridade</button>
                  <button className="btn btn-sm btn-danger" onClick={() => setModal({ kind: 'escalonar' })}><Icon name="up" />Escalonar</button>
                </div>
              )}
              {['resolvido', 'fechado'].includes(t.status) && (
                <Link className="btn btn-sm" to={`/conhecimento/novo?ticket=${t.id}`}><Icon name="book" />Criar artigo com esta solução</Link>
              )}
            </div>
          )}

          {isRequester && open && (
            <div className="card side-card">
              <h3>Precisa cancelar?</h3>
              <p className="small muted" style={{ margin: 0 }}>Se o problema se resolveu sozinho, cancele o chamado para liberar a fila.</p>
              <button className="btn btn-sm btn-danger" onClick={() => window.confirm('Cancelar este chamado?') && action('cancelar', {}, 'Chamado cancelado.')}>Cancelar chamado</button>
            </div>
          )}

          <div className="card side-card">
            <h3>Detalhes</h3>
            <dl className="kv">
              <dt>Fila</dt><dd>{t.team_name || '—'}</dd>
              <dt>Responsável</dt><dd>{t.assignee_name || <i className="muted">sem responsável</i>}</dd>
              <dt>Categoria</dt><dd>{t.category_name || '—'}</dd>
              <dt>Impacto</dt><dd>{{ alto: 'Alto', medio: 'Médio', baixo: 'Baixo' }[t.impact]}</dd>
              <dt>Urgência</dt><dd>{{ alta: 'Alta', media: 'Média', baixa: 'Baixa' }[t.urgency]}</dd>
              <dt>Atualizado</dt><dd>{fmtDate(t.updated_at)}</dd>
              {t.resolved_at && <><dt>Resolvido</dt><dd>{fmtDate(t.resolved_at)}</dd></>}
              {t.satisfaction && <><dt>Avaliação</dt><dd>{'★'.repeat(t.satisfaction)}{'☆'.repeat(5 - t.satisfaction)}{t.satisfaction_comment && <div className="small muted">“{t.satisfaction_comment}”</div>}</dd></>}
            </dl>
          </div>

          {staff && (
            <div className="card side-card">
              <div className="row">
                <span className="avatar lg">{initials(t.requester_name)}</span>
                <div>
                  <Link to={`/solicitantes/${t.requester_id}`}><b>{t.requester_name}</b></Link>
                  <div className="small muted">{t.requester_department}</div>
                  <div className="small muted">{t.requester_email} · {t.requester_phone}</div>
                </div>
              </div>
              <h3>Outros chamados do solicitante</h3>
              {data.requester_history.length === 0 && <span className="small muted">Primeiro chamado desta pessoa.</span>}
              {data.requester_history.map((h) => (
                <Link key={h.id} to={`/chamados/${h.id}`} className="small" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, color: 'var(--text)' }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><span className="mono muted">{h.code}</span> {h.title}</span>
                  <StatusBadge status={h.status} />
                </Link>
              ))}
              <Link to={`/solicitantes/${t.requester_id}`} className="small">Histórico completo →</Link>
            </div>
          )}
        </div>
      </div>

      {modal?.kind === 'resolver' && (
        <Modal title="Resolver chamado" onClose={() => setModal(null)}>
          <TextForm label="Solução aplicada" hint="O solicitante verá este texto. Ele pode virar um artigo da base de conhecimento."
            submit="Marcar como resolvido" onSubmit={(v) => patch({ status: 'resolvido', solution: v }, 'Chamado resolvido.')} />
        </Modal>
      )}
      {modal?.kind === 'reabrir' && (
        <Modal title="Reabrir chamado" onClose={() => setModal(null)}>
          <TextForm label="O que ainda não funciona?" submit="Reabrir" onSubmit={(v) => action('reabrir', { reason: v }, 'Chamado reaberto.')} />
        </Modal>
      )}
      {modal?.kind === 'escalonar' && (
        <Modal title="Escalonar chamado" onClose={() => setModal(null)}>
          <EscalateForm t={t} meta={meta} onSubmit={(body) => run(() => api(`/tickets/${id}/escalate`, { method: 'POST', body }), 'Chamado escalonado.')} />
        </Modal>
      )}
      {modal?.kind === 'prioridade' && (
        <Modal title="Alterar prioridade" onClose={() => setModal(null)}>
          <PriorityForm t={t} onSubmit={(body) => patch(body, 'Prioridade atualizada e prazos recalculados.')} />
        </Modal>
      )}
    </>
  );
}

function SlaCard({ t, meta }) {
  const s = t.sla;
  const bg = { no_prazo: 'var(--good-soft)', cumprido: 'var(--good-soft)', em_risco: 'var(--warn-soft)', violado: 'var(--crit-soft)', pausado: 'var(--neutral-soft)' }[s.status];
  const fg = { no_prazo: 'var(--good)', cumprido: 'var(--good)', em_risco: 'var(--warn)', violado: 'var(--crit)', pausado: 'var(--text-2)' }[s.status];
  const policy = meta.sla.find((p) => p.priority === t.priority);
  return (
    <div className="card side-card">
      <div className="row between"><h3>SLA</h3><SlaBadge sla={s} /></div>
      <div className="sla-box" style={{ background: bg }}>
        <span className="small" style={{ color: fg, fontWeight: 600 }}><Icon name="clock" size={14} /> Solução</span>
        <span className="big" style={{ color: fg }}>{slaText(s)}</span>
        {!['cumprido'].includes(s.status) && !t.resolved_at && (
          <div className="meter"><i style={{ width: `${Math.min(100, s.elapsed_percent)}%`, background: fg }} /></div>
        )}
        <span className="small muted">Prazo: {fmtDate(s.effective_due_at)}{s.paused_minutes > 0 && ` (inclui ${fmtDuration(s.paused_minutes)} pausado)`}</span>
      </div>
      <dl className="kv">
        <dt>1ª resposta</dt>
        <dd>
          {t.first_response_at ? fmtDate(t.first_response_at) : 'pendente'}{' '}
          <span className={`badge ${t.response_sla === 'violado' ? 'b-crit' : t.response_sla === 'cumprido' ? 'b-good' : ''}`}>
            {t.response_sla === 'violado' ? 'fora do prazo' : t.response_sla === 'cumprido' ? 'no prazo' : `até ${fmtDate(t.response_due_at)}`}
          </span>
        </dd>
        <dt>Meta</dt><dd>{policy ? `resposta ${fmtDuration(policy.response_minutes)} · solução ${fmtDuration(policy.resolution_minutes)}` : '—'}</dd>
      </dl>
    </div>
  );
}

function Composer({ ticketId, staff, onDone, onError, waiting }) {
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);

  async function send(e) {
    e.preventDefault();
    if (!body.trim() && !files.length) return;
    setBusy(true);
    try {
      if (files.length) {
        const form = new FormData();
        for (const f of files) form.append('files', f);
        await api(`/tickets/${ticketId}/attachments`, { method: 'POST', form });
      }
      if (body.trim()) await api(`/tickets/${ticketId}/comments`, { method: 'POST', body: { body, internal } });
      setBody(''); setFiles([]); setInternal(false);
      if (input.current) input.current.value = '';
      await onDone();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="composer" onSubmit={send}>
      {waiting && <div className="alert alert-info">A equipe aguarda sua resposta. Ao responder, o atendimento é retomado automaticamente.</div>}
      <textarea className="textarea" value={body} onChange={(e) => setBody(e.target.value)} style={internal ? { background: 'var(--warn-soft)' } : undefined}
        placeholder={internal ? 'Nota interna — visível só para a equipe de TI' : 'Escreva uma resposta…'} aria-label="Comentário" />
      <div className="row between">
        <div className="row">
          <label className="btn btn-sm btn-ghost" style={{ cursor: 'pointer' }}>
            <Icon name="clip" />Anexar
            <input ref={input} type="file" multiple hidden onChange={(e) => setFiles([...e.target.files])} />
          </label>
          {files.map((f) => <span key={f.name} className="badge">{f.name}</span>)}
          {staff && (
            <label className="checkbox"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />Nota interna</label>
          )}
        </div>
        <button className="btn btn-primary" disabled={busy || (!body.trim() && !files.length)}>{busy ? 'Enviando…' : 'Enviar'}</button>
      </div>
      <span className="small muted">Anexos até 5 MB: imagens, PDF, Office, TXT, LOG, CSV, ZIP.</span>
    </form>
  );
}

function Rating({ ticket, onRate }) {
  const [n, setN] = useState(ticket.satisfaction || 0);
  const [comment, setComment] = useState(ticket.satisfaction_comment || '');
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row">
        <span className="stars" role="radiogroup" aria-label="Nota de 1 a 5">
          {[1, 2, 3, 4, 5].map((i) => (
            <button type="button" key={i} className={i <= n ? 'on' : ''} onClick={() => setN(i)} aria-label={`${i} de 5`}>★</button>
          ))}
        </span>
        {ticket.satisfaction && <span className="small muted">Sua nota atual: {ticket.satisfaction}</span>}
      </div>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input className="input" placeholder="Comentário (opcional)" value={comment} onChange={(e) => setComment(e.target.value)} />
        <button className="btn" disabled={!n} onClick={() => onRate(n, comment)}>Avaliar</button>
      </div>
    </div>
  );
}

function Modal({ title, children, onClose }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="card-pad">
          <div className="row between"><h2>{title}</h2><button className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Fechar">✕</button></div>
          {children}
        </div>
      </div>
    </div>
  );
}

function TextForm({ label, hint, submit, onSubmit }) {
  const [v, setV] = useState('');
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit(v); }}>
      <label className="field"><span>{label}</span>
        <textarea className="textarea" autoFocus value={v} onChange={(e) => setV(e.target.value)} required minLength={5} />
        {hint && <small>{hint}</small>}
      </label>
      <button className="btn btn-primary">{submit}</button>
    </form>
  );
}

function EscalateForm({ t, meta, onSubmit }) {
  const current = meta.teams.find((x) => x.id === t.team_id);
  const [team, setTeam] = useState(String(current?.escalation_team_id || ''));
  const [reason, setReason] = useState('');
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit({ team_id: team || null, reason }); }}>
      <p className="small muted" style={{ margin: 0 }}>
        O nível de escalonamento sobe para N{t.escalation_level + 1} e os administradores são avisados.
        Escolher outra fila faz o escalonamento funcional (o chamado fica sem responsável na nova fila).
      </p>
      <label className="field"><span>Fila de destino</span>
        <select className="select" value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">Manter na fila atual ({current?.name || '—'})</option>
          {meta.teams.filter((x) => x.id !== t.team_id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <label className="field"><span>Motivo</span>
        <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={5}
          placeholder="Ex.: precisa de acesso administrativo ao servidor" />
      </label>
      <button className="btn btn-primary">Escalonar</button>
    </form>
  );
}

function PriorityForm({ t, onSubmit }) {
  const [impact, setImpact] = useState(t.impact);
  const [urgency, setUrgency] = useState(t.urgency);
  const [reason, setReason] = useState('');
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit({ impact, urgency, reason }); }}>
      <div className="grid grid-2e">
        <label className="field"><span>Impacto</span>
          <select className="select" value={impact} onChange={(e) => setImpact(e.target.value)}>
            <option value="alto">Alto</option><option value="medio">Médio</option><option value="baixo">Baixo</option>
          </select>
        </label>
        <label className="field"><span>Urgência</span>
          <select className="select" value={urgency} onChange={(e) => setUrgency(e.target.value)}>
            <option value="alta">Alta</option><option value="media">Média</option><option value="baixa">Baixa</option>
          </select>
        </label>
      </div>
      <label className="field"><span>Justificativa</span>
        <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: afeta todo o setor" />
      </label>
      <p className="small muted" style={{ margin: 0 }}>Os prazos de SLA são recalculados a partir da abertura do chamado.</p>
      <button className="btn btn-primary">Salvar</button>
    </form>
  );
}
