import { useState, useEffect, useCallback, useRef } from 'react';
import {
  IconPhone, IconPhoneCall, IconCircleDot, IconCalendarPlus, IconTrash,
  IconExternalLink, IconRefresh, IconPlus, IconSend,
} from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { useConfirm, useChoose } from '../components/Dialogs';
import { CreateModal } from '../components/CreateModal';
import { workspaceProvider as wp } from '../workspaceProvider';

const p2 = (n) => String(n).padStart(2, '0');
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const nice = (s) => { if (!s) return ''; const p = String(s).split('-'); return `${+p[1]}/${+p[2]}`; };

// outcome -> tone (matches the current CRM pill colouring)
const TONE = (o) => ['booked', 'interested', 'closed'].includes(o) ? 'green'
  : o === 'callback' ? 'orange' : ['not interested', 'dnc'].includes(o) ? 'red' : 'gray';
const OUTCOMES = ['called', 'no answer', 'voicemail', 'callback', 'interested', 'booked', 'closed', 'not interested', 'dnc'];
// the status tabs (left of "All leads"); 'tocall' is the not-yet-worked bucket.
const TABS = [
  ['tocall', 'To call'], ['called', 'Called'], ['callback', 'Callback'], ['no answer', 'No answer'],
  ['voicemail', 'Voicemail'], ['interested', 'Interested'], ['booked', 'Booked'], ['closed', 'Closed'],
];

// ---- the call / edit detail panel for one lead ----
function LeadDetail({ leadId, onLogged, onChanged }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [fu, setFu] = useState('');
  const [bk, setBk] = useState(null);     // booking draft or null
  const [bkMsg, setBkMsg] = useState('');
  const [statuses, setStatuses] = useState([]);
  const [targets, setTargets] = useState([]);
  const [confirmNode, confirm] = useConfirm();
  const [chooseNode, choose] = useChoose();

  const load = useCallback(() => {
    setErr('');
    wp.crmGet('lead', `?id=${leadId}`).then((d) => { setData(d); setNote(''); setFu(''); }).catch((e) => setErr(e.message || String(e)));
  }, [leadId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { wp.crmGet('meta').then((m) => setStatuses(m.statuses || [])).catch(() => {}); }, []);
  useEffect(() => { wp.crmGet('sendtargets').then((d) => setTargets(d.targets || [])).catch(() => {}); }, []);

  if (err && !data) return <div className="t-login-error" style={{ margin: 12 }}>{err}</div>;
  if (!data) return <div className="t-loading">Loading…</div>;
  const l = data.lead;

  const logCall = async (outcome) => {
    setErr('');
    try {
      await wp.crmPost('call', { lead_id: l.id, outcome, note, followup: fu, today: todayIso() });
      onLogged && onLogged(l.id);
    } catch (e) { setErr(e.message || String(e)); }
  };
  const saveField = async (field, value) => {
    try { await wp.crmPost('save', { id: l.id, [field]: value }); onChanged && onChanged(); }
    catch (e) { setErr(e.message || String(e)); }
  };
  const uncall = async () => {
    if (!(await confirm({ title: 'Remove off called', message: 'Remove every logged call on this lead? Its status reverts to what the remaining calls left it at.', confirmLabel: 'Remove calls' }))) return;
    try { await wp.crmPost('uncall', { lead_id: l.id, from: '', to: '' }); load(); onChanged && onChanged(); }
    catch (e) { setErr(e.message || String(e)); }
  };
  const addCycle = async () => {
    try { await wp.crmPost('addcycle', { id: l.id }); load(); } catch (e) { setErr(e.message || String(e)); }
  };
  const sendToCloser = async () => {
    const to = await choose({ title: 'Send to closer', options: targets.map((t) => ({ value: t.username, label: `${t.name || t.username}`, hint: t.username })) });
    if (!to) return;
    try { await wp.crmPost('send', { lead_id: l.id, to }); onChanged && onChanged(); } catch (e) { setErr(e.message || String(e)); }
  };
  const openBooking = () => { setBkMsg(''); setBk({ title: `Meeting with ${l.business || 'lead'}`, day: (l.next_followup && l.next_followup >= todayIso()) ? l.next_followup : todayIso(), time: '10:00', duration_min: 30, notes: '' }); };
  const book = async () => {
    setBkMsg('Booking…');
    try {
      await wp.bookingCreate({ title: bk.title, day: bk.day, time: bk.time, duration_min: Number(bk.duration_min) || 30, phone: l.phone || '', notes: bk.notes, client_business: l.business || '', client_lead_id: l.id });
      await wp.crmPost('call', { lead_id: l.id, outcome: 'booked', today: todayIso(), note: `booked ${bk.day} ${bk.time}${bk.notes ? ' - ' + bk.notes : ''}` });
      setBk(null); setBkMsg('');
      onLogged && onLogged(l.id);
    } catch (e) { setBkMsg(e.message || String(e)); }
  };

  return (
    <div className="t-cycle-detail">
      <div className="t-cycle-dtitle">{l.business || `Lead #${l.id}`}
        <span className={'t-tag ' + TONE(l.status)} style={{ marginLeft: 8 }}>{l.status}</span></div>
      <div className="t-cell-muted" style={{ fontSize: 13, marginBottom: 6 }}>
        {[l.category, l.niche, l.city].filter(Boolean).join(' · ')}
        {l.website && <> · <a href={/^https?:/i.test(l.website) ? l.website : 'https://' + l.website} target="_blank" rel="noopener noreferrer">{l.website} <IconExternalLink size={11} /></a></>}
      </div>
      {err && <div className="t-login-error">{err}</div>}

      <div className="t-dial-phones">
        <span className="t-field-label"><span>Business</span></span>
        {l.phone ? <a className="t-dial-phone" href={`tel:${l.phone}`}><IconPhone size={14} />{l.phone}</a> : <span className="t-cell-muted">no phone</span>}
      </div>

      <div className="t-cell-muted" style={{ fontSize: 13, margin: '6px 0' }}>
        {data.days.length ? <>called on: {data.days.map((d) => <span key={d.day} className="t-tag gray" style={{ marginRight: 4 }}>{nice(d.day)} · {d.last}</span>)}
          <button className="t-btn" style={{ marginLeft: 6 }} onClick={uncall}><IconRefresh size={13} />Remove off called</button></>
          : 'never called'}
        {l.next_followup && <> · next call: <b>{nice(l.next_followup)}</b></>}
      </div>

      {/* log a call */}
      <div className="t-widget-head" style={{ marginTop: 8 }}>Log a call</div>
      <div className="t-widget-card">
        <div className="t-dial-outs">
          {OUTCOMES.map((o) => (
            <button key={o} className={'t-dial-out ' + TONE(o)} onClick={() => logCall(o)}>{o}</button>
          ))}
        </div>
        <div className="t-dial-callrow">
          <label className="t-modal-field" style={{ flex: 2 }}><span>Note (added to notes)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="what they said" /></label>
          <label className="t-modal-field" style={{ flex: 1 }}><span>Call them again on</span>
            <input type="date" value={fu} onChange={(e) => setFu(e.target.value)} /></label>
        </div>
      </div>

      {/* book into calendar */}
      <div className="t-widget-head" style={{ marginTop: 12, display: 'flex', alignItems: 'center' }}>Book into calendar
        {!bk && <button className="t-btn" style={{ marginLeft: 'auto' }} onClick={openBooking}><IconCalendarPlus size={14} />Book a meeting</button>}
      </div>
      {bk && (
        <div className="t-widget-card">
          <div className="t-dial-callrow">
            <label className="t-modal-field" style={{ flex: 2 }}><span>What</span>
              <input value={bk.title} onChange={(e) => setBk({ ...bk, title: e.target.value })} /></label>
            <label className="t-modal-field" style={{ flex: 1 }}><span>Date</span>
              <input type="date" value={bk.day} onChange={(e) => setBk({ ...bk, day: e.target.value })} /></label>
            <label className="t-modal-field" style={{ flex: 1 }}><span>Time</span>
              <input type="time" value={bk.time} onChange={(e) => setBk({ ...bk, time: e.target.value })} /></label>
            <label className="t-modal-field" style={{ flex: 1 }}><span>Length</span>
              <select value={bk.duration_min} onChange={(e) => setBk({ ...bk, duration_min: Number(e.target.value) })}>
                {[15, 30, 45, 60, 90].map((n) => <option key={n} value={n}>{n} min</option>)}
              </select></label>
          </div>
          <div className="t-dial-callrow">
            <label className="t-modal-field" style={{ flex: 3 }}><span>Notes</span>
              <input value={bk.notes} onChange={(e) => setBk({ ...bk, notes: e.target.value })} placeholder="what the meeting is about" /></label>
            <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
              <button className="t-btn solid" onClick={book}>Add to calendar</button>
              <button className="t-btn" onClick={() => setBk(null)}>Cancel</button>
            </div>
          </div>
          {bkMsg && <div className="t-cell-muted" style={{ fontSize: 13 }}>{bkMsg}</div>}
        </div>
      )}

      {/* sale cycle */}
      <div className="t-widget-head" style={{ marginTop: 12 }}>Sale cycle</div>
      <div className="t-widget-card">
        {l.in_cycle ? <div style={{ color: 'var(--t-color-green)' }}>✓ in the sale cycle</div>
          : <button className="t-btn" onClick={addCycle}><IconCircleDot size={14} />Add to sale cycle</button>}
      </div>

      {/* send to a linked closer (setter -> closer) */}
      {targets.length > 0 && ['assigned', 'prospecting'].includes(l.pipeline || 'assigned') && (
        <>
          <div className="t-widget-head" style={{ marginTop: 12 }}>Send to closer</div>
          <div className="t-widget-card">
            <button className="t-btn" onClick={sendToCloser}><IconSend size={14} />Send this lead to a closer</button>
          </div>
        </>
      )}

      {/* working fields (rep-editable) */}
      <div className="t-widget-head" style={{ marginTop: 12 }}>Working fields</div>
      <div className="t-widget-card">
        <div className="t-field-row"><div className="t-field-label"><span>Status</span></div>
          <select className="t-edit-input" defaultValue={l.status} onChange={(e) => saveField('status', e.target.value)}>
            {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
          </select></div>
        <div className="t-field-row"><div className="t-field-label"><span>Next call date</span></div>
          <input className="t-edit-input" type="date" defaultValue={l.next_followup || ''} onBlur={(e) => saveField('next_followup', e.target.value)} /></div>
        <div className="t-field-row"><div className="t-field-label"><span>Deal value $</span></div>
          <input className="t-edit-input" type="number" defaultValue={l.deal_value || 0} onBlur={(e) => saveField('deal_value', Number(e.target.value) || 0)} /></div>
        <div className="t-field-row"><div className="t-field-label"><span>Notes</span></div>
          <textarea className="t-edit-textarea" defaultValue={l.notes || ''} onBlur={(e) => saveField('notes', e.target.value)} /></div>
      </div>
      {confirmNode}{chooseNode}
    </div>
  );
}

export function Dialer() {
  const [tab, setTab] = useState('tocall');     // a TABS key, 'called', or 'all'
  const [leads, setLeads] = useState([]);
  const [selId, setSelId] = useState(null);
  const [stats, setStats] = useState(null);
  const [err, setErr] = useState('');
  const [pipelines, setPipelines] = useState({ assigned: true });
  const [pipeline, setPipeline] = useState('assigned');
  const [cats, setCats] = useState([]);
  const [prospect, setProspect] = useState(false);
  const [confirmNode, confirm] = useConfirm();

  const PIPE = `&pipeline=${encodeURIComponent(pipeline)}`;
  const loadStats = useCallback(() => { wp.crmGet('stats', `?pipeline=${encodeURIComponent(pipeline)}`).then(setStats).catch(() => {}); }, [pipeline]);
  const loadList = useCallback(() => {
    setErr('');
    const p = tab === 'all' ? wp.crmGet('leads', `?x=1${PIPE}`)
      : tab === 'called' ? wp.crmGet('day', `?mode=called${PIPE}`)
      : wp.crmGet('bystatus', `?status=${encodeURIComponent(tab)}${PIPE}`);
    p.then((rows) => setLeads(Array.isArray(rows) ? rows : [])).catch((e) => { setLeads([]); setErr(e.message || String(e)); });
  }, [tab, pipeline]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    wp.crmGet('meta').then((m) => {
      const pl = m.pipelines || { assigned: true };
      setPipelines(pl);
      const first = ['assigned', 'prospecting', 'inbound'].find((k) => pl[k]) || 'assigned';
      setPipeline(first);
    }).catch(() => {});
    wp.crmGet('categories').then((d) => setCats((d.categories || []).filter((c) => !c.archived))).catch(() => {});
  }, []);
  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => { loadStats(); }, [loadStats]);

  const PIPE_TABS = [['assigned', 'Assigned'], ['prospecting', 'Prospecting'], ['inbound', 'Inbound']].filter(([k]) => pipelines[k]);
  const addProspect = async (vals, confirmed) => {
    const body = { ...vals, lead_category: vals.lead_category || 'business', confirm: confirmed || false };
    const r = await wp.crmPost('addprospect', body);
    if (r && r.ok === false && r.duplicate) {
      const d = r.duplicate;
      if (await confirm({ title: 'Possible duplicate', message: `A lead "${d.business || ''}" ${d.city ? '(' + d.city + ')' : ''} already exists${d.mine ? ' and is yours' : d.owned ? ' (owned by someone else)' : ''}. Add this prospect anyway?`, confirmLabel: 'Add anyway', danger: false })) {
        await wp.crmPost('addprospect', { ...body, confirm: true });
      } else return;
    }
    setProspect(false); loadList(); loadStats();
  };

  // after logging a call: refresh counts + list; advance to the next lead in the queue.
  const onLogged = (id) => {
    loadStats();
    const idx = leads.findIndex((l) => l.id === id);
    wp.crmGet(tab === 'all' ? 'leads' : tab === 'called' ? 'day' : 'bystatus',
      tab === 'all' ? `?x=1${PIPE}` : tab === 'called' ? `?mode=called${PIPE}` : `?status=${encodeURIComponent(tab)}${PIPE}`)
      .then((rows) => {
        const list = Array.isArray(rows) ? rows : [];
        setLeads(list);
        if (tab === 'tocall' && list.length) setSelId(list[Math.min(Math.max(idx, 0), list.length - 1)].id);
        else if (!list.find((x) => x.id === id)) setSelId(list[0]?.id || null);
      }).catch(() => {});
  };
  const onChanged = () => { loadStats(); loadList(); };

  const StatHead = () => (
    <div className="t-dial-stats">
      <span><b>{stats?.dials ?? '—'}</b> dials</span>
      <span><b>{stats?.contacts ?? '—'}</b> contacts</span>
      <span><b>{stats?.booked ?? '—'}</b> booked</span>
      <span><b>{stats?.due ?? '—'}</b> to call</span>
    </div>
  );

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object"><IconPhoneCall size={16} stroke={2} />Dialer</span>
          <span className="t-bc-sep">{' / '}</span>
        </div>
        <div className="t-record-title">My queue</div>
        <div className="t-spacer" />
        <StatHead />
        <ThemeToggle /><UserMenu />
      </div>

      {PIPE_TABS.length > 1 && (
        <div className="t-viewbar">
          {PIPE_TABS.map(([k, label]) => (
            <button key={k} className={'t-view-tab' + (pipeline === k ? ' active' : '')} onClick={() => { setPipeline(k); setSelId(null); }}>{label}</button>
          ))}
          <div className="t-spacer" />
          {pipeline === 'prospecting' && pipelines.prospecting && (
            <button className="t-btn solid" onClick={() => setProspect(true)}><IconPlus size={14} stroke={2} />Add prospect</button>
          )}
        </div>
      )}

      <div className="t-viewbar" style={{ flexWrap: 'wrap', height: 'auto', minHeight: 40, gap: 2 }}>
        {TABS.map(([k, label]) => (
          <button key={k} className={'t-view-tab' + (tab === k ? ' active' : '')} onClick={() => { setTab(k); setSelId(null); }}>{label}</button>
        ))}
        <button className={'t-view-tab' + (tab === 'all' ? ' active' : '')} onClick={() => { setTab('all'); setSelId(null); }}>All leads</button>
        {PIPE_TABS.length <= 1 && pipeline === 'prospecting' && (
          <><div className="t-spacer" /><button className="t-btn solid" onClick={() => setProspect(true)}><IconPlus size={14} stroke={2} />Add prospect</button></>
        )}
      </div>

      <CreateModal title="Add a prospect" open={prospect} fields={[
        { name: 'business', label: 'Business' },
        { name: 'website', label: 'Website' },
        { name: 'phone', label: 'Phone' },
        { name: 'city', label: 'City' },
        { name: 'contact', label: 'Contact name' },
        { name: 'niche', label: 'Niche' },
        { name: 'lead_category', label: 'Category', type: 'select', options: cats.map((c) => c.key), default: 'business' },
      ]} onClose={() => setProspect(false)} onSubmit={(v) => addProspect(v, false)} />
      {confirmNode}

      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}

      <div className="t-split">
        <div className="t-split-left">
          <div className="t-split-head">{leads.length} {tab === 'tocall' ? 'to call' : tab === 'all' ? 'leads' : tab}</div>
          {leads.length === 0 ? <div className="t-empty" style={{ padding: 12 }}>Nothing here.</div> : leads.map((l) => (
            <div key={l.id} className={'t-cycle-row' + (selId === l.id ? ' sel' : '')} onClick={() => setSelId(l.id)}>
              <div className="t-cycle-rowname">{l.business || `Lead #${l.id}`}</div>
              <div className="t-cell-muted" style={{ fontSize: 13 }}>
                {l.phone || 'no phone'}
                {l.next_followup && l.next_followup < todayIso() && tab === 'tocall' ? ' · overdue' : ''}
                {tab === 'called' && l.day_outcome ? ` · ${l.day_outcome}` : ''}
              </div>
              <span className={'t-tag ' + TONE(l.status)}>{l.status}</span>
            </div>
          ))}
        </div>
        <div className="t-split-right">
          {selId ? <LeadDetail leadId={selId} onLogged={onLogged} onChanged={onChanged} />
            : <div className="t-empty" style={{ padding: 16 }}>Pick a lead on the left to call it.</div>}
        </div>
      </div>
    </>
  );
}
