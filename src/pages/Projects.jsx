import { useState, useEffect, useCallback } from 'react';
import { useGetIdentity } from 'ra-core';
import {
  IconBriefcase, IconPlus, IconTrash, IconPencil, IconArrowUp, IconArrowDown, IconNote,
  IconCircleCheck, IconCircleDot, IconChevronLeft, IconUserPlus, IconRefresh, IconX,
} from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { useConfirm, usePrompt } from '../components/Dialogs';
import { workspaceProvider as wp } from '../workspaceProvider';

const KIND_LABEL = { step: 'Step', task: 'Task', worker: 'Workers' };

// ---- employee (worker/PM) project detail ----
function EmployeeDetail({ projectId, me, onChanged }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [newStep, setNewStep] = useState({ name: '', kind: 'step', assignee: '', due_date: '' });
  const [confirmNode, confirm] = useConfirm();
  const [promptNode, prompt] = usePrompt();
  const load = useCallback(() => {
    setErr('');
    wp.projGet(false, 'detail', `?id=${projectId}`).then(setD).catch((e) => setErr(e.message || String(e)));
  }, [projectId]);
  useEffect(() => { load(); }, [load]);
  const act = (fn) => async (...a) => { setErr(''); try { await fn(...a); load(); onChanged && onChanged(); } catch (e) { setErr(e.message || String(e)); } };

  if (err && !d) return <div className="t-login-error" style={{ margin: 12 }}>{err}</div>;
  if (!d) return <div className="t-loading">Loading…</div>;
  const p = d.project; const steps = d.steps || []; const workers = d.workers || [];
  const canEdit = d.can_edit; const completed = d.completed;
  const workerNames = workers.map((w) => w.username);

  const taskUpdate = act(async (s, patch) => { await wp.projPost(false, 'task-update', { step_id: s.id, ...patch }); });
  const saveField = act(async (field, value) => { await wp.projPost(false, 'save', { id: p.id, [field]: value }); });
  const complete = act(async () => { if (!(await confirm({ title: 'Complete project', message: 'Mark this project complete?', confirmLabel: 'Complete', danger: false }))) return; await wp.projPost(false, 'complete', { id: p.id }); });
  const reopen = act(async () => { await wp.projPost(false, 'reopen', { id: p.id }); });
  const addStep = act(async () => {
    if (!newStep.name.trim() && newStep.kind !== 'worker') return;
    await wp.projPost(false, 'step-add', { id: p.id, name: newStep.name.trim(), kind: newStep.kind, assignee: newStep.assignee, due_date: newStep.due_date });
    setNewStep({ name: '', kind: 'step', assignee: '', due_date: '' });
  });
  const renameStep = act(async (s) => { const n = await prompt({ title: 'Rename', label: 'Name', initial: s.name }); if (!n || n === s.name) return; await wp.projPost(false, 'step-rename', { id: p.id, step_id: s.id, name: n }); });
  const delStep = act(async (s) => { if (!(await confirm({ title: 'Delete step', message: `Delete "${s.name}"?`, confirmLabel: 'Delete' }))) return; await wp.projPost(false, 'step-delete', { id: p.id, step_id: s.id }); });
  const notesStep = act(async (s) => { const n = await prompt({ title: 'Notes', label: 'Notes', initial: s.notes || '', multiline: true, allowEmpty: true }); if (n == null) return; await wp.projPost(false, 'step-notes', { id: p.id, step_id: s.id, notes: n }); });
  const setCurrent = act(async (s) => { await wp.projPost(false, 'step-current', { id: p.id, step_id: s.id }); });
  const move = act(async (idx, dir) => { const order = steps.map((s) => s.id); const j = idx + dir; if (j < 0 || j >= order.length) return; [order[idx], order[j]] = [order[j], order[idx]]; await wp.projPost(false, 'step-move', { id: p.id, order }); });

  return (
    <div className="t-cycle-detail">
      <div className="t-cycle-dtitle">{p.business || p.title}
        {completed ? <span className="t-tag green" style={{ marginLeft: 8 }}>complete</span> : <span className="t-tag blue" style={{ marginLeft: 8 }}>open</span>}
        {d.is_worker && !canEdit ? <span className="t-tag gray" style={{ marginLeft: 8 }}>worker</span> : null}</div>
      {err && <div className="t-login-error">{err}</div>}

      {canEdit && (
        <div className="t-cycle-actions">
          <button className="t-btn solid" onClick={complete}><IconCircleCheck size={14} />Complete</button>
          {completed && <button className="t-btn" onClick={reopen}><IconRefresh size={14} />Reopen</button>}
        </div>
      )}
      {completed && canEdit && <p className="t-settings-note">Reopen the project to edit its steps.</p>}

      <div className="t-widget-head" style={{ marginTop: 8 }}>Steps & tasks</div>
      <div className="t-steps">
        {steps.length === 0 && <div className="t-empty">No steps yet.</div>}
        {steps.map((s, i) => {
          const mine = s.kind === 'task' && s.assignee === me;
          const editable = canEdit && !completed;
          return (
            <div key={s.id} className={'t-step' + (s.id === p.current_step_id ? ' current' : '') + (s.done ? ' done' : '')}>
              {s.kind === 'task'
                ? <button className="t-icon-btn" title={mine ? 'Toggle done' : 'Task'} disabled={!mine || completed} onClick={() => taskUpdate(s, { done: !s.done })}>
                    {s.done ? <IconCircleCheck size={16} /> : <IconCircleDot size={16} style={{ opacity: 0.4 }} />}</button>
                : <button className="t-icon-btn" title="Set current" disabled={!editable} onClick={() => editable && setCurrent(s)}>
                    {s.id === p.current_step_id ? <IconCircleDot size={16} /> : s.done ? <IconCircleCheck size={16} /> : <IconCircleDot size={16} style={{ opacity: 0.3 }} />}</button>}
              <span className="t-step-name">
                <span className="t-tag gray" style={{ marginRight: 6 }}>{KIND_LABEL[s.kind]}</span>{s.name}
                {s.kind === 'task' && s.assignee ? <span className="t-cell-muted"> · @{s.assignee}{s.due_date ? ` · due ${s.due_date}` : ''}</span> : null}
                {s.kind === 'worker' && s.workers ? <span className="t-cell-muted"> · {s.workers}</span> : null}
              </span>
              <span className="t-step-tools">
                {mine && !completed && <button className="t-icon-btn" title="Task notes" onClick={async () => { const n = await prompt({ title: 'Task notes', label: 'Notes', initial: s.notes || '', multiline: true, allowEmpty: true }); if (n != null) taskUpdate(s, { notes: n }); }}><IconNote size={14} /></button>}
                {editable && <>
                  <button className="t-icon-btn" title="Up" onClick={() => move(i, -1)}><IconArrowUp size={14} /></button>
                  <button className="t-icon-btn" title="Down" onClick={() => move(i, 1)}><IconArrowDown size={14} /></button>
                  <button className="t-icon-btn" title="Notes" onClick={() => notesStep(s)}><IconNote size={14} /></button>
                  <button className="t-icon-btn" title="Rename" onClick={() => renameStep(s)}><IconPencil size={14} /></button>
                  <button className="t-icon-btn" title="Delete" onClick={() => delStep(s)}><IconTrash size={14} /></button>
                </>}
              </span>
            </div>
          );
        })}
      </div>

      {canEdit && !completed && (
        <div className="t-step-add" style={{ flexWrap: 'wrap' }}>
          <input className="t-edit-input" placeholder="New step/task name…" value={newStep.name} onChange={(e) => setNewStep((x) => ({ ...x, name: e.target.value }))} />
          <select className="t-edit-input" style={{ width: 110 }} value={newStep.kind} onChange={(e) => setNewStep((x) => ({ ...x, kind: e.target.value }))}>
            <option value="step">Step</option><option value="task">Task</option><option value="worker">Workers</option>
          </select>
          {newStep.kind === 'task' && <>
            <select className="t-edit-input" style={{ width: 130 }} value={newStep.assignee} onChange={(e) => setNewStep((x) => ({ ...x, assignee: e.target.value }))}>
              <option value="">— assignee —</option>{workerNames.map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
            <input className="t-edit-input" style={{ width: 150 }} type="date" value={newStep.due_date} onChange={(e) => setNewStep((x) => ({ ...x, due_date: e.target.value }))} />
          </>}
          <button className="t-btn" onClick={addStep}><IconPlus size={14} />Add</button>
        </div>
      )}

      {canEdit && (
        <>
          <div className="t-widget-head" style={{ marginTop: 12 }}>Project details</div>
          <div className="t-widget-card">
            <div className="t-field-row"><div className="t-field-label"><span>Status</span></div>
              <input className="t-edit-input" defaultValue={p.status || ''} disabled={completed} onBlur={(e) => saveField('status', e.target.value)} /></div>
            <div className="t-field-row"><div className="t-field-label"><span>Next step</span></div>
              <input className="t-edit-input" defaultValue={p.next_step || ''} disabled={completed} onBlur={(e) => saveField('next_step', e.target.value)} /></div>
            <div className="t-field-row"><div className="t-field-label"><span>Next step date</span></div>
              <input className="t-edit-input" type="date" defaultValue={p.next_step_date || ''} disabled={completed} onBlur={(e) => saveField('next_step_date', e.target.value)} /></div>
            <div className="t-field-row"><div className="t-field-label"><span>Deal value</span></div>
              <input className="t-edit-input" type="number" defaultValue={p.deal_value || 0} disabled={completed} onBlur={(e) => saveField('deal_value', Number(e.target.value) || 0)} /></div>
            <div className="t-field-row"><div className="t-field-label"><span>Notes</span></div>
              <input className="t-edit-input" defaultValue={p.notes || ''} disabled={completed} onBlur={(e) => saveField('notes', e.target.value)} /></div>
          </div>
        </>
      )}
      <div className="t-widget-head" style={{ marginTop: 12 }}>Workers</div>
      <div className="t-widget-card"><div className="t-field-value">{workers.length ? workers.map((w) => w.username).join(', ') : <span className="t-cell-muted">none — added by an admin</span>}</div></div>
      {confirmNode}{promptNode}
    </div>
  );
}

// ---- admin project detail ----
function AdminDetail({ projectId, candidates, onChanged }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { setErr(''); wp.projGet(true, '', `?id=${projectId}`).then(setD).catch((e) => setErr(e.message || String(e))); }, [projectId]);
  useEffect(() => { load(); }, [load]);
  const act = (fn) => async (...a) => { setErr(''); try { await fn(...a); load(); onChanged && onChanged(); } catch (e) { setErr(e.message || String(e)); } };
  if (err && !d) return <div className="t-login-error" style={{ margin: 12 }}>{err}</div>;
  if (!d) return <div className="t-loading">Loading…</div>;
  const p = d.project; const workers = d.workers || [];
  const setPm = act(async (pm) => { await wp.projPost(true, '', { id: p.id, action: 'set_pm', pm }); });
  const addWorker = act(async (username) => { if (!username) return; await wp.projPost(true, '', { id: p.id, action: 'add_worker', username }); });
  const removeWorker = act(async (username) => { await wp.projPost(true, '', { id: p.id, action: 'remove_worker', username }); });

  return (
    <div className="t-cycle-detail">
      <div className="t-cycle-dtitle">{p.business || p.title}</div>
      {err && <div className="t-login-error">{err}</div>}
      <div className="t-widget-head" style={{ marginTop: 8 }}>Project manager</div>
      <div className="t-widget-card">
        <div className="t-field-row"><div className="t-field-label"><span>PM</span></div>
          <select className="t-edit-input" value={p.pm_username || ''} onChange={(e) => setPm(e.target.value)}>
            <option value="">— none —</option>
            {candidates.pms.map((e) => <option key={e.username} value={e.username}>{e.name} (@{e.username})</option>)}
          </select></div>
      </div>
      <div className="t-widget-head" style={{ marginTop: 12 }}>Workers</div>
      <div className="t-widget-card">
        {workers.length === 0 && <div className="t-cell-muted">No workers assigned.</div>}
        {workers.map((w) => (
          <div key={w.username} className="t-field-row">
            <div className="t-field-value">@{w.username}</div>
            <button className="t-icon-btn" title="Remove" onClick={() => removeWorker(w.username)}><IconX size={14} /></button>
          </div>
        ))}
        <div className="t-step-add" style={{ marginTop: 8 }}>
          <select className="t-edit-input" id="addw" defaultValue="">
            <option value="">— add a worker —</option>
            {candidates.workers.map((e) => <option key={e.username} value={e.username}>{e.name} (@{e.username})</option>)}
          </select>
          <button className="t-btn" onClick={() => { const el = document.getElementById('addw'); addWorker(el.value); el.value = ''; }}><IconUserPlus size={14} />Add</button>
        </div>
      </div>
      <div className="t-widget-head" style={{ marginTop: 12 }}>Steps</div>
      <div className="t-steps">
        {(d.steps || []).length === 0 && <div className="t-empty">No steps.</div>}
        {(d.steps || []).map((s) => (
          <div key={s.id} className="t-step">
            <span className="t-step-name"><span className="t-tag gray" style={{ marginRight: 6 }}>{KIND_LABEL[s.kind]}</span>{s.name}
              {s.assignee ? <span className="t-cell-muted"> · @{s.assignee}</span> : null}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Projects() {
  const { data: identity } = useGetIdentity();
  const isAdmin = !!identity?.is_admin;
  const me = (identity?.username || '').toLowerCase();
  const [mode, setMode] = useState('mine');
  const [list, setList] = useState([]);
  const [candidates, setCandidates] = useState({ pms: [], workers: [] });
  const [selId, setSelId] = useState(null);
  const [err, setErr] = useState('');
  const admin = mode === 'admin';

  const load = useCallback(() => {
    setErr('');
    if (admin) wp.projGet(true, '', '').then((d) => { setList(d.projects || []); setCandidates(d.candidates || { pms: [], workers: [] }); }).catch((e) => setErr(e.message || String(e)));
    else wp.projGet(false, 'list', '').then((d) => setList(d.projects || d.leads || [])).catch((e) => setErr(e.message || String(e)));
  }, [admin]);
  useEffect(() => { setSelId(null); load(); }, [load]);

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object"><IconBriefcase size={16} stroke={2} />Projects</span>
          <span className="t-bc-sep">{' / '}</span>
        </div>
        <div className="t-record-title">{admin ? 'All projects' : 'My projects'}</div>
        <div className="t-spacer" />
        {isAdmin && (
          <div className="t-viewbar" style={{ border: 'none', height: 'auto', padding: 0, gap: 4 }}>
            <button className={'t-view-tab' + (mode === 'mine' ? ' active' : '')} onClick={() => setMode('mine')}>My projects</button>
            <button className={'t-view-tab' + (mode === 'admin' ? ' active' : '')} onClick={() => setMode('admin')}>All (assign)</button>
          </div>
        )}
        <ThemeToggle /><UserMenu />
      </div>

      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}

      <div className="t-split">
        <div className="t-split-left">
          <div className="t-split-head">Projects ({list.length})</div>
          {list.length === 0 ? <div className="t-empty" style={{ padding: 12 }}>No projects.</div> : list.map((p) => (
            <div key={p.id} className={'t-cycle-row' + (selId === p.id ? ' sel' : '')} onClick={() => setSelId(p.id)}>
              <div className="t-cycle-rowname">{p.business || p.title}</div>
              <div className="t-cell-muted" style={{ fontSize: 13 }}>
                {p.completed_at || p.completed ? 'complete' : 'open'}{p.pm_username ? ` · PM @${p.pm_username}` : ''}
              </div>
            </div>
          ))}
        </div>
        <div className="t-split-right">
          {selId == null ? <div className="t-empty" style={{ padding: 16 }}>Select a project.</div>
            : admin ? <AdminDetail projectId={selId} candidates={candidates} onChanged={load} />
              : <EmployeeDetail projectId={selId} me={me} onChanged={load} />}
        </div>
      </div>
    </>
  );
}
