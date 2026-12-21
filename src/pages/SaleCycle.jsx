import { useState, useEffect, useCallback } from 'react';
import { useGetIdentity } from 'ra-core';
import {
  IconRefresh, IconPlus, IconTrash, IconPencil, IconArrowUp, IconArrowDown,
  IconCircleCheck, IconCircleDot, IconFlag, IconX, IconUsers, IconChevronLeft, IconNote,
} from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { useConfirm, usePrompt } from '../components/Dialogs';
import { workspaceProvider as wp } from '../workspaceProvider';

const LOST_REASONS = {
  price: 'price / budget', competitor: 'went with a competitor', no_response: 'no response / ghosted',
  not_decision_maker: 'not the decision maker', timing: 'timing / not now', no_need: 'no perceived need',
  bad_fit: 'bad fit', other: 'other',
};

// ---- Add-candidate picker ----
function AddCandidate({ admin, owner, onClose, onAdded }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [err, setErr] = useState('');
  const search = useCallback(() => {
    const qs = `?q=${encodeURIComponent(q)}${admin && owner ? `&owner=${encodeURIComponent(owner)}` : ''}`;
    wp.scGet(admin, 'candidates', qs).then((d) => setList(d.leads || [])).catch((e) => setErr(e.message));
  }, [q, admin, owner]);
  useEffect(() => { const t = setTimeout(search, 250); return () => clearTimeout(t); }, [search]);
  const add = async (id) => { setErr(''); try { await wp.scPost(admin, 'add', { id }); onAdded(); } catch (e) { setErr(e.message || String(e)); } };
  return (
    <div className="t-cmd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="t-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="t-modal-head">Add a lead to the sale cycle<button className="t-icon-btn" onClick={onClose}><IconX size={16} /></button></div>
        <div className="t-modal-body">
          <input className="t-edit-input" placeholder="Search your leads…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus style={{ marginBottom: 8 }} />
          {err && <div className="t-login-error">{err}</div>}
          {list.length === 0 ? <div className="t-empty">No matching candidates.</div> : list.map((l) => (
            <div key={l.id} className="t-pick-row">
              <div><b>{l.business || `Lead #${l.id}`}</b>{l.contact ? <span className="t-cell-muted"> · {l.contact}</span> : null}
                <div className="t-cell-muted" style={{ fontSize: 13 }}>{[l.city, l.category].filter(Boolean).join(' · ')}</div></div>
              <button className="t-btn" onClick={() => add(l.id)}><IconPlus size={14} />Add</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---- Lose (couldn't close) modal ----
function LoseModal({ onClose, onConfirm }) {
  const [codes, setCodes] = useState([]);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const toggle = (c) => setCodes((x) => x.includes(c) ? x.filter((y) => y !== c) : [...x, c]);
  const go = async () => {
    setErr('');
    if (!codes.length) { setErr("Pick at least one reason."); return; }
    if (codes.includes('other') && !note.trim()) { setErr("A note is required for 'other'."); return; }
    try { await onConfirm(codes, note); } catch (e) { setErr(e.message || String(e)); }
  };
  return (
    <div className="t-cmd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="t-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="t-modal-head">Couldn't close — why?</div>
        <div className="t-modal-body">
          {Object.entries(LOST_REASONS).map(([c, label]) => (
            <label key={c} className="t-checkoff"><input type="checkbox" className="t-checkbox" checked={codes.includes(c)} onChange={() => toggle(c)} />{label}</label>
          ))}
          <label className="t-modal-field"><span>Note {codes.includes('other') ? '(required)' : '(optional)'}</span>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          {err && <div className="t-login-error">{err}</div>}
        </div>
        <div className="t-modal-foot">
          <button className="t-btn" onClick={onClose}>Cancel</button>
          <button className="t-btn solid" onClick={go}>Mark as lost</button>
        </div>
      </div>
    </div>
  );
}

// ---- Steps whiteboard for a selected lead ----
function CycleDetail({ admin, leadId, onChanged }) {
  const [data, setData] = useState(null);
  const [client, setClient] = useState(null);
  const [err, setErr] = useState('');
  const [newStep, setNewStep] = useState('');
  const [lose, setLose] = useState(false);
  const [confirmNode, confirm] = useConfirm();
  const [promptNode, prompt] = usePrompt();

  const load = useCallback(() => {
    setErr('');
    wp.scGet(admin, 'steps', `?id=${leadId}`).then(setData).catch((e) => setErr(e.message || String(e)));
    wp.get(`/leads/${leadId}`).then(setClient).catch(() => {});
  }, [admin, leadId]);
  useEffect(() => { load(); }, [load]);

  const act = (fn) => async (...a) => { setErr(''); try { await fn(...a); load(); onChanged && onChanged(); } catch (e) { setErr(e.message || String(e)); } };

  const steps = (data && data.steps) || [];
  const curId = data && data.lead && data.lead.current_step_id;

  const addStep = act(async () => { if (!newStep.trim()) return; await wp.scPost(admin, 'step-add', { id: leadId, name: newStep.trim() }); setNewStep(''); });
  const renameStep = act(async (s) => { const n = await prompt({ title: 'Rename step', label: 'Step name', initial: s.name }); if (!n || n === s.name) return; await wp.scPost(admin, 'step-rename', { id: leadId, step_id: s.id, name: n }); });
  const delStep = act(async (s) => { if (!(await confirm({ title: 'Delete step', message: `Delete step "${s.name}"?`, confirmLabel: 'Delete' }))) return; await wp.scPost(admin, 'step-delete', { id: leadId, step_id: s.id }); });
  const notesStep = act(async (s) => { const n = await prompt({ title: 'Step notes', label: 'Notes', initial: s.notes || '', multiline: true, allowEmpty: true }); if (n == null) return; await wp.scPost(admin, 'step-notes', { id: leadId, step_id: s.id, notes: n }); });
  const setCurrent = act(async (s) => { await wp.scPost(admin, 'step-current', { id: leadId, step_id: s.id }); });
  const move = act(async (idx, dir) => {
    const order = steps.map((s) => s.id);
    const j = idx + dir; if (j < 0 || j >= order.length) return;
    [order[idx], order[j]] = [order[j], order[idx]];
    await wp.scPost(admin, 'step-move', { id: leadId, order });
  });

  const close = act(async () => { if (!(await confirm({ title: 'Close (won)', message: 'Mark this deal as CLOSED / WON? A project will be created.', confirmLabel: 'Close — won', danger: false }))) return; await wp.scPost(admin, 'close', { id: leadId }); });
  const reopen = act(async () => { await wp.scPost(admin, 'reopen', { id: leadId }); });
  const newCycle = act(async () => { if (!(await confirm({ title: 'New cycle', message: 'Start a fresh sale cycle on this client? Steps reset.', confirmLabel: 'Start new cycle', danger: false }))) return; await wp.scPost(admin, 'new-cycle', { id: leadId }); });
  const doLose = async (reasons, note) => { await wp.scPost(admin, 'lose', { id: leadId, reasons, note }); setLose(false); load(); onChanged && onChanged(); };

  const saveClient = act(async (field, value) => { await wp.scPost(admin, 'save', { id: leadId, [field]: value }); });

  if (err && !data) return <div className="t-login-error" style={{ margin: 12 }}>{err}</div>;
  if (!data) return <div className="t-loading">Loading…</div>;

  return (
    <div className="t-cycle-detail">
      <div className="t-cycle-dtitle">{data.lead.business || `Lead #${leadId}`}
        {admin && data.owner ? <span className="t-tag gray" style={{ marginLeft: 8 }}>{data.owner}</span> : null}</div>
      {err && <div className="t-login-error">{err}</div>}

      <div className="t-cycle-actions">
        <button className="t-btn solid" onClick={close}><IconCircleCheck size={14} />Close (won)</button>
        <button className="t-btn" onClick={() => setLose(true)}><IconFlag size={14} />Couldn't close</button>
        <button className="t-btn" onClick={reopen}><IconRefresh size={14} />Reopen</button>
        <button className="t-btn" onClick={newCycle}><IconPlus size={14} />New cycle</button>
      </div>

      <div className="t-widget-head" style={{ marginTop: 8 }}>Steps</div>
      <div className="t-steps">
        {steps.length === 0 && <div className="t-empty">No steps yet — add the first below.</div>}
        {steps.map((s, i) => (
          <div key={s.id} className={'t-step' + (s.id === curId ? ' current' : '') + (s.done ? ' done' : '')}>
            <button className="t-icon-btn" title={s.id === curId ? 'Current step' : 'Set as current'} onClick={() => setCurrent(s)}>
              {s.id === curId ? <IconCircleDot size={16} /> : s.done ? <IconCircleCheck size={16} /> : <IconCircleDot size={16} style={{ opacity: 0.3 }} />}
            </button>
            <span className="t-step-name">{s.name}{s.notes ? <span className="t-cell-muted" title={s.notes}> · note</span> : null}</span>
            <span className="t-step-tools">
              <button className="t-icon-btn" title="Up" onClick={() => move(i, -1)}><IconArrowUp size={14} /></button>
              <button className="t-icon-btn" title="Down" onClick={() => move(i, 1)}><IconArrowDown size={14} /></button>
              <button className="t-icon-btn" title="Notes" onClick={() => notesStep(s)}><IconNote size={14} /></button>
              <button className="t-icon-btn" title="Rename" onClick={() => renameStep(s)}><IconPencil size={14} /></button>
              <button className="t-icon-btn" title="Delete" onClick={() => delStep(s)}><IconTrash size={14} /></button>
            </span>
          </div>
        ))}
      </div>
      <div className="t-step-add">
        <input className="t-edit-input" placeholder="Add a step…" value={newStep} onChange={(e) => setNewStep(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addStep()} />
        <button className="t-btn" onClick={addStep}><IconPlus size={14} />Add</button>
      </div>

      {client && (
        <>
          <div className="t-widget-head" style={{ marginTop: 12 }}>Client details</div>
          <div className="t-widget-card">
            <div className="t-field-row"><div className="t-field-label"><span>Deal value</span></div>
              <input className="t-edit-input" type="number" defaultValue={client.deal_value || 0} onBlur={(e) => saveClient('deal_value', Number(e.target.value) || 0)} /></div>
            <div className="t-field-row"><div className="t-field-label"><span>Next step date</span></div>
              <input className="t-edit-input" type="date" defaultValue={client.next_followup || ''} onBlur={(e) => saveClient('next_followup', e.target.value)} /></div>
            <div className="t-field-row"><div className="t-field-label"><span>Notes</span></div>
              <input className="t-edit-input" defaultValue={client.notes || ''} onBlur={(e) => saveClient('notes', e.target.value)} /></div>
          </div>
        </>
      )}

      {lose && <LoseModal onClose={() => setLose(false)} onConfirm={doLose} />}
      {confirmNode}{promptNode}
    </div>
  );
}

export function SaleCycle() {
  const { data: identity } = useGetIdentity();
  const isAdmin = !!identity?.is_admin;
  const [mode, setMode] = useState('mine');     // 'mine' | 'admin'
  const [leads, setLeads] = useState([]);
  const [selId, setSelId] = useState(null);
  const [reps, setReps] = useState([]);
  const [selOwner, setSelOwner] = useState(null);
  const [adding, setAdding] = useState(false);
  const [closedView, setClosedView] = useState(null); // null | 'won' | 'lost'
  const [closed, setClosed] = useState([]);
  const [err, setErr] = useState('');
  const [promptNode, prompt] = usePrompt();

  const admin = mode === 'admin';

  const loadLeads = useCallback(() => {
    if (admin && !selOwner) { setLeads([]); return; }
    const qs = admin ? `?owner=${encodeURIComponent(selOwner)}` : '';
    wp.scGet(admin, 'list', qs).then((d) => setLeads(d.leads || [])).catch((e) => setErr(e.message || String(e)));
  }, [admin, selOwner]);

  const loadReps = useCallback(() => { wp.scGet(true, 'reps').then((d) => setReps(d.reps || [])).catch((e) => setErr(e.message || String(e))); }, []);

  useEffect(() => { if (admin) loadReps(); else loadLeads(); }, [admin, loadReps, loadLeads]);
  useEffect(() => { if (admin && selOwner) loadLeads(); }, [admin, selOwner, loadLeads]);

  const openClosed = (outcome) => {
    setClosedView(outcome); setSelId(null);
    const qs = `?outcome=${outcome}${admin && selOwner ? `&owner=${encodeURIComponent(selOwner)}` : ''}`;
    wp.scGet(admin, 'closed', qs).then((d) => setClosed(d.leads || [])).catch((e) => setErr(e.message || String(e)));
  };

  const reassign = async (lead) => {
    const owner = await prompt({ title: 'Reassign lead', label: 'Reassign to which rep username?', initial: lead.owner || '', placeholder: 'username' });
    if (!owner) return;
    setErr('');
    try { await wp.scPost(true, 'reassign', { id: lead.id, owner }); loadLeads(); } catch (e) { setErr(e.message || String(e)); }
  };

  // Admin reps overview (before drilling into a rep)
  if (admin && !selOwner) {
    return (
      <>
        <Header mode={mode} setMode={setMode} isAdmin={isAdmin} title="Sale cycle — all reps" />
        {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}
        <div className="t-table-wrap">
          {reps.length === 0 ? <div className="t-empty">No reps with cycle activity yet.</div> : (
            <table className="t-table">
              <thead><tr><th>Rep</th><th>In cycle</th><th>Won</th><th>Lost</th><th></th></tr></thead>
              <tbody>
                {reps.map((r) => (
                  <tr key={r.owner} onClick={() => { setSelOwner(r.owner); setClosedView(null); }}>
                    <td className="t-cell-primary"><IconUsers size={14} />{r.owner_name || r.owner}</td>
                    <td>{r.in_cycle}</td><td className="t-tag green" style={{ display: 'table-cell' }}>{r.won}</td><td>{r.lost}</td>
                    <td><button className="t-btn" onClick={(e) => { e.stopPropagation(); setSelOwner(r.owner); }}>Open →</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <Header mode={mode} setMode={setMode} isAdmin={isAdmin}
        title={admin ? `Sale cycle — ${selOwner}` : 'My sale cycle'}
        onBack={admin ? () => { setSelOwner(null); setSelId(null); setClosedView(null); } : null} />

      <div className="t-viewbar">
        <button className={'t-view-tab' + (closedView === null ? ' active' : '')} onClick={() => { setClosedView(null); loadLeads(); }}>In cycle</button>
        <button className={'t-view-tab' + (closedView === 'won' ? ' active' : '')} onClick={() => openClosed('won')}>Won</button>
        <button className={'t-view-tab' + (closedView === 'lost' ? ' active' : '')} onClick={() => openClosed('lost')}>Lost</button>
        <div className="t-spacer" />
        {closedView === null && <button className="t-btn solid" onClick={() => setAdding(true)}><IconPlus size={14} />Add candidate</button>}
      </div>

      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}

      {closedView !== null ? (
        <div className="t-table-wrap">
          {closed.length === 0 ? <div className="t-empty">Nothing here yet.</div> : (
            <table className="t-table">
              <thead><tr><th>Client</th><th>When</th><th>By</th>{closedView === 'lost' && <th>Reasons</th>}<th>Deal value</th></tr></thead>
              <tbody>
                {closed.map((l) => (
                  <tr key={l.id}>
                    <td className="t-cell-primary">{l.business || `Lead #${l.id}`}</td>
                    <td className="t-cell-muted">{(l.cycle_outcome_at || '').slice(0, 10)}</td>
                    <td className="t-cell-muted">{l.cycle_outcome_by || '—'}</td>
                    {closedView === 'lost' && <td className="t-cell-muted">{(l.reasons || []).map((c) => LOST_REASONS[c] || c).join(', ')}</td>}
                    <td>{l.deal_value ? `$${l.deal_value}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="t-split">
          <div className="t-split-left">
            <div className="t-split-head">In cycle ({leads.length})</div>
            {leads.length === 0 ? <div className="t-empty" style={{ padding: 12 }}>No leads in the cycle.</div> : leads.map((l) => (
              <div key={l.id} className={'t-cycle-row' + (selId === l.id ? ' sel' : '')} onClick={() => setSelId(l.id)}>
                <div className="t-cycle-rowname">{l.business || `Lead #${l.id}`}</div>
                <div className="t-cell-muted" style={{ fontSize: 13 }}>{(l.steps || []).length} steps{admin ? ` · ${l.owner}` : ''}</div>
                {admin && <button className="t-icon-btn" title="Reassign" onClick={(e) => { e.stopPropagation(); reassign(l); }}><IconUsers size={14} /></button>}
              </div>
            ))}
          </div>
          <div className="t-split-right">
            {selId ? <CycleDetail admin={admin} leadId={selId} onChanged={loadLeads} />
              : <div className="t-empty" style={{ padding: 16 }}>Select a lead to see its steps.</div>}
          </div>
        </div>
      )}

      {adding && <AddCandidate admin={admin} owner={selOwner} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); loadLeads(); }} />}
      {promptNode}
    </>
  );
}

function Header({ mode, setMode, isAdmin, title, onBack }) {
  return (
    <div className="t-record-header">
      {onBack && <button className="t-icon-btn" onClick={onBack} title="Back"><IconChevronLeft size={18} /></button>}
      <div className="t-breadcrumb">
        <span className="t-bc-object"><IconCircleDot size={16} stroke={2} />Sale cycle</span>
        <span className="t-bc-sep">{' / '}</span>
      </div>
      <div className="t-record-title">{title}</div>
      <div className="t-spacer" />
      {isAdmin && (
        <div className="t-viewbar" style={{ border: 'none', height: 'auto', padding: 0, gap: 4 }}>
          <button className={'t-view-tab' + (mode === 'mine' ? ' active' : '')} onClick={() => setMode('mine')}>My cycle</button>
          <button className={'t-view-tab' + (mode === 'admin' ? ' active' : '')} onClick={() => setMode('admin')}>All reps</button>
        </div>
      )}
      <ThemeToggle /><UserMenu />
    </div>
  );
}
