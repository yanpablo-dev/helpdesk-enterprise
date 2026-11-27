// Gráficos em SVG sem dependências: linhas com cruz/tooltip e barras horizontais com tooltip.
import { useMemo, useRef, useState } from 'react';

export function LineChart({ data, series, height = 220, xLabel = (d) => d }) {
  const ref = useRef(null);
  const [hover, setHover] = useState(null);
  const W = 720;
  const H = height;
  const pad = { l: 34, r: 12, t: 12, b: 26 };
  const max = useMemo(() => {
    const m = Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key])));
    const step = m <= 5 ? 1 : m <= 10 ? 2 : m <= 25 ? 5 : 10;
    return Math.ceil(m / step) * step;
  }, [data, series]);
  const x = (i) => pad.l + (data.length <= 1 ? 0 : (i / (data.length - 1)) * (W - pad.l - pad.r));
  const y = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const ticks = [0, max / 2, max].map((v) => Math.round(v));
  const every = Math.ceil(data.length / 7);

  function move(e) {
    const rect = ref.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (data.length - 1));
    setHover(Math.min(data.length - 1, Math.max(0, i)));
  }

  const hd = hover !== null ? data[hover] : null;
  return (
    <div className="chart" onMouseLeave={() => setHover(null)}>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} onMouseMove={move} role="img"
        aria-label={`Gráfico de linhas: ${series.map((s) => s.label).join(' e ')}`}>
        <g className="axis">
          {ticks.map((t) => (
            <g key={t}>
              <line className="gridline" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">{t}</text>
            </g>
          ))}
          {data.map((d, i) => (i % every === 0 || i === data.length - 1) && (
            <text key={i} x={x(i)} y={H - 6} textAnchor="middle">{xLabel(d)}</text>
          ))}
        </g>
        {series.map((s) => (
          <polyline key={s.key} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
            points={data.map((d, i) => `${x(i)},${y(d[s.key])}`).join(' ')} />
        ))}
        {hd && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={H - pad.b} stroke="var(--border-strong)" strokeDasharray="3 3" />
            {series.map((s) => (
              <circle key={s.key} cx={x(hover)} cy={y(hd[s.key])} r="4.5" fill={s.color} stroke="var(--surface)" strokeWidth="2" />
            ))}
          </g>
        )}
      </svg>
      {hd && (
        <div className="tooltip" style={{ left: `calc(${(x(hover) / W) * 100}% + ${x(hover) / W > 0.7 ? -160 : 12}px)`, top: 8 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>{xLabel(hd, true)}</div>
          {series.map((s) => (
            <div className="tt-row" key={s.key}>
              <span><i style={{ display: 'inline-block', width: 10, height: 3, background: s.color, borderRadius: 2, marginRight: 6, verticalAlign: 'middle' }} />{s.label}</span>
              <b className="mono">{hd[s.key]}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Legend({ series }) {
  return (
    <div className="legend">
      {series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
    </div>
  );
}

export function BarList({ items, label, value, format = (v) => v }) {
  const max = Math.max(1, ...items.map(value));
  return (
    <div className="barlist">
      {items.map((it, i) => (
        <div className="bl-row" key={i} title={`${label(it)}: ${format(value(it))}`}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label(it)}</span>
          <b className="num">{format(value(it))}</b>
          <div className="bl-track"><i style={{ width: `${(value(it) / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

/** Barra empilhada de situação do SLA (cores de status sempre acompanhadas de rótulo). */
export function SlaStack({ parts }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div className="stack">
      <div className="stack-bar" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(', ')}>
        {parts.filter((p) => p.value > 0).map((p) => (
          <i key={p.label} title={`${p.label}: ${p.value}`} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
        ))}
      </div>
      <div className="row" style={{ gap: 14 }}>
        {parts.map((p) => (
          <span key={p.label} className="small" style={{ color: 'var(--text-2)' }}>
            <i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: p.color, marginRight: 6 }} />
            {p.label} <b className="mono" style={{ color: 'var(--text)' }}>{p.value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}
