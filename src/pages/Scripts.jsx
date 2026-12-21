import { useState, useEffect, useMemo } from 'react';
import { IconBook2, IconAlertTriangle, IconChevronDown } from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';

// Twenty-style rendering of the shared call-scripts content (public/scripts-content.json). The current
// CRM ships ten differently-themed pages (scripts.html, scripts2..10.html) over the SAME content JSON;
// this is that one content, rendered once in the Twenty design system.
const TABS = [
  ['types', 'Conversation types'], ['tools', 'Tools / objections'],
  ['tree', 'Decision tree'], ['close', 'Close checklist + CRM'],
];

function List({ items }) {
  return <ul className="t-sx-ul">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
}
function Lines({ lines }) {
  return <>{lines.map((l, i) => (
    <p key={i} className="t-sx-line"><span className="t-sx-who">{l.who}</span>{l.text}</p>
  ))}</>;
}

export function Scripts() {
  const [C, setC] = useState(null);
  const [err, setErr] = useState('');
  const [ltype, setLtype] = useState('agency');
  const [niche, setNiche] = useState('');
  const [pers, setPers] = useState('');
  const [tab, setTab] = useState('types');
  const [q, setQ] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    fetch('/scripts-content.json').then((r) => { if (!r.ok) throw new Error('could not load scripts'); return r.json(); })
      .then(setC).catch((e) => setErr(e.message || String(e)));
  }, []);

  const LT = useMemo(() => C && C.lead_types.find((t) => t.id === ltype), [C, ltype]);
  const niches = useMemo(() => C && LT ? C.niches.filter((n) => LT.niches.includes(n.id)) : [], [C, LT]);
  const N = useMemo(() => C && C.niches.find((n) => n.id === niche), [C, niche]);
  const P = useMemo(() => C && C.personalities.find((p) => p.id === pers), [C, pers]);

  // reset niche when the type changes if the current niche no longer applies
  useEffect(() => { if (N && LT && !LT.niches.includes(N.id)) setNiche(''); }, [LT, N]);

  if (err) return <div className="t-login-error" style={{ margin: 16 }}>{err}</div>;
  if (!C) return <div className="t-loading">Loading scripts…</div>;
  const R = C.rules;

  const filt = (text) => !q || String(text).toLowerCase().includes(q.toLowerCase());

  // One script, rendered as readable text (no card, no box).
  const Script = ({ title, meta, x }) => {
    const text = JSON.stringify(x) + title + meta;
    if (!filt(text)) return null;
    let nicheBits = [];
    if (N && x.niche_fields) {
      x.niche_fields.forEach((f) => {
        const v = N[f];
        if (f === 'sensitive') { if (v) nicheBits.push('REGULATED: ' + (N.cautions || []).join(' ')); }
        else if (Array.isArray(v)) nicheBits.push(f.replace('_', ' ') + ': ' + v.join('; '));
        else if (v) nicheBits.push(f.replace('_', ' ') + ': ' + v);
      });
    }
    return (
      <article className="t-sx-item">
        <h3 className="t-sx-h">{title}{meta ? <span className="t-sx-meta"> · {meta}</span> : null}</h3>
        {(x.when || x.trigger) && <p className="t-sx-dir"><span className="t-sx-dir-k">When</span> {x.when || x.trigger}</p>}
        {x.lines && <Lines lines={x.lines} />}
        {x.notes && x.notes.length ? <div className="t-sx-dir"><List items={x.notes} /></div> : null}
        {nicheBits.length ? <div className="t-sx-aside"><span className="t-sx-aside-k">{N.name}</span><List items={nicheBits} /></div> : null}
        {LT.id === 'agency' && x.agency ? <p className="t-sx-aside"><span className="t-sx-aside-k">Agency partner</span> {x.agency}</p> : null}
        {P && x.disc && x.disc[P.id] ? <p className="t-sx-aside"><span className="t-sx-aside-k">{P.name}</span> {x.disc[P.id]}</p> : null}
      </article>
    );
  };

  const Pick = ({ label, value, onChange, children }) => (
    <label className="t-sx-pick">
      <span>{label}</span>
      <span className="t-sx-pick-sel">
        <select value={value} onChange={onChange}>{children}</select>
        <IconChevronDown size={14} stroke={2} />
      </span>
    </label>
  );

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object"><IconBook2 size={16} stroke={2} />Scripts</span>
        </div>
        <div className="t-record-title">Call scripts</div>
        <div className="t-spacer" />
        <ThemeToggle /><UserMenu />
      </div>

      <div className="t-sx-page">
        <div className="t-sx-wrap">
          {/* pickers — one compact row */}
          <div className="t-sx-pickers">
            <Pick label="Type" value={ltype} onChange={(e) => setLtype(e.target.value)}>
              {C.lead_types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Pick>
            <Pick label="Niche" value={niche} onChange={(e) => setNiche(e.target.value)}>
              <option value="">Any niche</option>
              {niches.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            </Pick>
            <Pick label="Personality" value={pers} onChange={(e) => setPers(e.target.value)}>
              <option value="">Any personality</option>
              {C.personalities.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Pick>
            <input className="t-sx-filter" placeholder="Filter scripts…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>

          {/* rules — subtle collapsed note */}
          <div className="t-sx-rules">
            <button className="t-sx-rules-sum" onClick={() => setRulesOpen((o) => !o)} aria-expanded={rulesOpen}>
              <IconAlertTriangle size={14} stroke={2} />
              <span>Rules — evidence first, no guarantees, floor {R.pricing.floor}, Official Close = MSA + NDA + upfront.</span>
              <IconChevronDown size={14} stroke={2} className={'t-sx-rules-chev' + (rulesOpen ? ' open' : '')} />
            </button>
            {rulesOpen && (
              <div className="t-sx-rules-body">
                <p><span className="t-sx-aside-k">Core method</span> {R.core_method}</p>
                <h4>Steps</h4><List items={R.steps} />
                <h4>Non-negotiables</h4><List items={R.non_negotiables} />
                <p><span className="t-sx-aside-k">Pricing</span> {R.pricing.floor}. {R.pricing.note} {R.pricing.discounts}</p>
                <p><span className="t-sx-aside-k">Voice</span> {R.voice.is} <em>Not:</em> {R.voice.is_not}</p>
                {R.first_call_objective && <p><span className="t-sx-aside-k">First call</span> {R.first_call_objective}</p>}
              </div>
            )}
          </div>

          {/* context for the current selection */}
          <p className="t-sx-context">
            <b>{LT.name}.</b> {LT.note} <span className="t-sx-meta">Pricing: {LT.pricing}</span>
            {N && <> · <b>{N.name}</b>{N.sensitive ? ' (regulated)' : ''}</>}
            {P && <> · <b>{P.name}</b> — pace {P.pace}</>}
          </p>

          {/* underline tab bar */}
          <div className="t-sx-tabbar">
            {TABS.map(([k, label]) => (
              <button key={k} className={'t-sx-tab' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>

          {/* body — single readable column */}
          <div className="t-sx-body">
            {tab === 'types' && C.conversation_types.map((x, i) => <Script key={i} title={x.name} meta={`${x.stage} · ${x.scripts}`} x={x} />)}
            {tab === 'tools' && (<>
              {N && N.objections && N.objections.length ? (
                <section className="t-sx-item">
                  <h3 className="t-sx-h">{N.name} — niche objections</h3>
                  {N.objections.map((o, i) => <p key={i} className="t-sx-line"><span className="t-sx-who">“{o.objection}”</span>{o.response}</p>)}
                </section>
              ) : null}
              {C.tools.filter((x) => !x.agency_only || LT.id === 'agency').map((x, i) => <Script key={i} title={x.name} meta={[x.category, x.script].filter(Boolean).join(' · ')} x={x} />)}
            </>)}
            {tab === 'tree' && C.decision_tree.map((d, i) => (
              <article key={i} className="t-sx-item">
                <h3 className="t-sx-h">{d.if}</h3>
                {d.then.map((s, j) => <p key={j} className="t-sx-line">{j ? '→ ' : ''}{s}</p>)}
              </article>
            ))}
            {tab === 'close' && (<>
              <article className="t-sx-item">
                <h3 className="t-sx-h">Official close checklist</h3>
                {C.close_checklist.map((s, i) => <p key={i} className="t-sx-line">☐ {s}</p>)}
              </article>
              <article className="t-sx-item">
                <h3 className="t-sx-h">CRM note template</h3>
                {C.crm_template.map((f, i) => <p key={i} className="t-sx-line"><span className="t-sx-who">{f.field}</span>[{f.hint}]</p>)}
              </article>
            </>)}
          </div>
        </div>
      </div>
    </>
  );
}
