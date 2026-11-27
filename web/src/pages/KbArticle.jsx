import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtDate } from '../util.js';
import Icon from '../components/Icon.jsx';
import { DemoTag } from '../components/Badges.jsx';

export default function KbArticle({ editing: startEditing = false }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { staff } = useApp();
  const [article, setArticle] = useState(null);
  const [editing, setEditing] = useState(startEditing);
  const [voted, setVoted] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (id) api(`/kb/${id}`).then(setArticle).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <div className="alert alert-error">{error} <Link to="/conhecimento">Voltar</Link></div>;
  if (editing) return <Editor article={id ? article : null} sourceTicket={params.get('ticket')} onSaved={(a) => { setArticle(a); setEditing(false); }} />;
  if (!article) return <div className="spinner" />;

  async function vote(helpful) {
    const r = await api(`/kb/${article.id}/feedback`, { method: 'POST', body: { helpful } });
    setArticle({ ...article, ...r });
    setVoted(true);
  }

  return (
    <>
      <div className="row between">
        <Link to="/conhecimento" className="btn btn-sm btn-ghost"><Icon name="back" />Base de conhecimento</Link>
        {staff && <button className="btn btn-sm" onClick={() => setEditing(true)}><Icon name="edit" />Editar</button>}
      </div>
      <article className="card card-pad stack" style={{ maxWidth: 860, gap: 14 }}>
        <div className="row">
          <span className="badge b-accent">{article.category_name || 'Geral'}</span>
          {!article.published && <span className="badge b-warn">Rascunho</span>}
          {article.is_demo && <DemoTag />}
        </div>
        <h1>{article.title}</h1>
        {article.summary && <p className="muted" style={{ margin: 0, fontSize: 15 }}>{article.summary}</p>}
        <div className="small muted">Por {article.author_name || '—'} · atualizado em {fmtDate(article.updated_at, false)} · {article.views} visualizações</div>
        <div className="kb-body">{article.body}</div>
        {article.tags && <div className="row">{article.tags.split(',').map((t) => t.trim()).filter(Boolean).map((t) => <span key={t} className="badge">#{t}</span>)}</div>}
        <div className="card-pad" style={{ background: 'var(--surface-2)', borderRadius: 10 }}>
          {voted ? <b>Obrigado pelo retorno!</b> : (
            <div className="row">
              <b>Este artigo resolveu seu problema?</b>
              <button className="btn btn-sm" onClick={() => vote(true)}>👍 Sim</button>
              <button className="btn btn-sm" onClick={() => vote(false)}>👎 Não</button>
              <Link to="/chamados/novo" className="small">Ainda preciso de ajuda → abrir chamado</Link>
            </div>
          )}
          <div className="small muted" style={{ marginTop: 6 }}>{article.helpful_yes} pessoas acharam útil · {article.helpful_no} não</div>
        </div>
      </article>
    </>
  );
}

function Editor({ article, sourceTicket, onSaved }) {
  const { meta } = useApp();
  const navigate = useNavigate();
  const [f, setF] = useState({ title: '', summary: '', body: '', tags: '', category_id: '', published: true });
  const [error, setError] = useState('');

  useEffect(() => {
    if (article) setF({ ...article, category_id: article.category_id || '' });
    else if (sourceTicket) {
      api(`/tickets/${sourceTicket}`).then(({ ticket: t }) => setF((x) => ({
        ...x, title: t.title, category_id: t.category_id || '',
        summary: `Como resolver: ${t.title.toLowerCase()}`,
        body: `Sintoma\n${t.description}\n\nSolução\n${t.solution || ''}`,
      }))).catch(() => {});
    }
  }, [article, sourceTicket]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  async function save(e) {
    e.preventDefault();
    setError('');
    try {
      const body = { ...f, category_id: f.category_id || null, source_ticket_id: article ? undefined : sourceTicket || undefined };
      const saved = article
        ? await api(`/kb/${article.id}`, { method: 'PATCH', body })
        : await api('/kb', { method: 'POST', body });
      if (article) onSaved({ ...article, ...saved });
      else navigate(`/conhecimento/${saved.id}`, { replace: true });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <div className="page-head"><div><h1>{article ? 'Editar artigo' : 'Novo artigo'}</h1>
        {sourceTicket && <p>Rascunho criado a partir do chamado. Revise antes de publicar.</p>}</div></div>
      <form className="card card-pad stack" style={{ maxWidth: 860 }} onSubmit={save}>
        {error && <div className="alert alert-error">{error}</div>}
        <label className="field"><span>Título</span><input className="input" value={f.title} onChange={set('title')} required /></label>
        <label className="field"><span>Resumo</span><input className="input" value={f.summary} onChange={set('summary')} /></label>
        <label className="field"><span>Categoria</span>
          <select className="select" value={f.category_id} onChange={set('category_id')}>
            <option value="">Geral</option>
            {meta.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="field"><span>Conteúdo</span>
          <textarea className="textarea" style={{ minHeight: 280 }} value={f.body} onChange={set('body')} required /></label>
        <label className="field"><span>Palavras-chave</span>
          <input className="input" value={f.tags} onChange={set('tags')} placeholder="separadas por vírgula" />
          <small>Ajudam a busca e as sugestões na abertura de chamados.</small></label>
        <label className="checkbox"><input type="checkbox" checked={f.published} onChange={set('published')} />Publicado (visível para solicitantes)</label>
        <div className="row">
          <button className="btn btn-primary">Salvar</button>
          <button type="button" className="btn btn-ghost" onClick={() => (article ? onSaved(article) : navigate(-1))}>Cancelar</button>
        </div>
      </form>
    </>
  );
}
