import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import Icon from '../components/Icon.jsx';

export default function KnowledgeBase() {
  const { meta, staff } = useApp();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState(null);
  const q = params.get('q') || '';
  const cat = params.get('category_id') || '';
  const [text, setText] = useState(q);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (cat) qs.set('category_id', cat);
    setItems(null);
    api(`/kb?${qs}`).then(setItems).catch(() => setItems([]));
  }, [q, cat]);

  function update(next) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) { if (v) p.set(k, v); else p.delete(k); }
    setParams(p);
  }

  const usedCats = meta.categories.filter((c) => c.active);
  return (
    <>
      <div className="page-head">
        <div><h1>Base de conhecimento</h1><p>Soluções passo a passo para os problemas mais comuns.</p></div>
        {staff && <Link to="/conhecimento/novo" className="btn btn-primary"><Icon name="plus" />Novo artigo</Link>}
      </div>
      <form className="card card-pad row" onSubmit={(e) => { e.preventDefault(); update({ q: text.trim() }); }}>
        <Icon name="search" />
        <input className="input" style={{ flex: 1, minWidth: 200 }} value={text} onChange={(e) => setText(e.target.value)}
          placeholder="Ex.: senha expirada, VPN, impressora offline" aria-label="Buscar artigos" />
        <select className="select" style={{ width: 'auto' }} value={cat} onChange={(e) => update({ category_id: e.target.value })} aria-label="Categoria">
          <option value="">Todas as categorias</option>
          {usedCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="btn">Buscar</button>
      </form>

      {!items ? <div className="spinner" /> : items.length === 0 ? (
        <div className="card empty">
          Nenhum artigo encontrado{q && <> para “{q}”</>}. <Link to="/chamados/novo">Abrir um chamado</Link>
        </div>
      ) : (
        <>
          {q && <p className="muted" style={{ margin: 0 }}>{items.length} resultado(s) para “{q}”, ordenados por relevância.</p>}
          <div className="kb-grid">
            {items.map((a) => (
              <Link key={a.id} to={`/conhecimento/${a.id}`} className="card kb-card">
                <div className="row between">
                  <span className="badge b-accent">{a.category_name || 'Geral'}</span>
                  {!a.published && <span className="badge b-warn">Rascunho</span>}
                </div>
                <h3>{a.title}</h3>
                <span className="small muted">{a.summary}</span>
                <span className="small muted" style={{ marginTop: 'auto' }}>
                  {a.views} visualizações · {a.helpful_yes + a.helpful_no > 0
                    ? `${Math.round((a.helpful_yes / (a.helpful_yes + a.helpful_no)) * 100)}% acharam útil` : 'sem avaliações'}
                </span>
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  );
}
