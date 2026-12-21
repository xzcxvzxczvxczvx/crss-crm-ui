import { useState, useEffect, useCallback } from 'react';
import { useGetIdentity } from 'ra-core';
import { IconCalendarEvent, IconPlus, IconTrash, IconClock, IconPhone, IconUser, IconBan } from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { useConfirm } from '../components/Dialogs';
import { workspaceProvider as wp } from '../workspaceProvider';

// Default range: 60 days back .. 120 days forward (covers past + upcoming bookings).
const iso = (d) => d.toISOString().slice(0, 10);
function defaultRange() {
  const from = new Date(); from.setDate(from.getDate() - 60);
  const to = new Date(); to.setDate(to.getDate() + 120);
  return { from: iso(from), to: iso(to) };
}

function BookingModal({ admin, staff, onClose, onSaved }) {
  const [f, setF] = useState({ title: '', day: iso(new Date()), time: '10:00', duration_min: 30, phone: '', notes: '', staff_id: '', client_business: '', client_contact: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  const submit = async () => {
    setErr(''); setBusy(true);
    try {
      const payload = {
        title: f.title, day: f.day, time: f.time, duration_min: Number(f.duration_min) || 30,
        phone: f.phone, notes: f.notes, client_business: f.client_business,
        client_names: f.client_contact ? [f.client_contact] : [],
        staff_id: f.staff_id ? Number(f.staff_id) : null,
      };
      if (admin) await wp.bookingAdminCreate(payload);
      else await wp.bookingCreate(payload);
      onSaved();
    } catch (e) { setErr(e.message || String(e)); setBusy(false); }
  };

  return (
    <div className="t-cmd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="t-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="t-modal-head">{admin ? 'New booking (shared calendar)' : 'New booking'}</div>
        <div className="t-modal-body">
          <label className="t-modal-field"><span>Title</span>
            <input type="text" value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Discovery call — Acme" autoFocus /></label>
          <label className="t-modal-field"><span>Date</span>
            <input type="date" value={f.day} onChange={(e) => set('day', e.target.value)} /></label>
          <label className="t-modal-field"><span>Time</span>
            <input type="time" value={f.time} onChange={(e) => set('time', e.target.value)} /></label>
          <label className="t-modal-field"><span>Length (minutes)</span>
            <input type="number" min="5" max="600" value={f.duration_min} onChange={(e) => set('duration_min', e.target.value)} /></label>
          <label className="t-modal-field"><span>Phone</span>
            <input type="text" value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="512-555-0100" /></label>
          <label className="t-modal-field"><span>Client / business</span>
            <input type="text" value={f.client_business} onChange={(e) => set('client_business', e.target.value)} placeholder="Acme Roofing" /></label>
          <label className="t-modal-field"><span>Client contact</span>
            <input type="text" value={f.client_contact} onChange={(e) => set('client_contact', e.target.value)} placeholder="Jane Doe" /></label>
          <label className="t-modal-field"><span>Staff (optional)</span>
            <select value={f.staff_id} onChange={(e) => set('staff_id', e.target.value)}>
              <option value="">— none —</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></label>
          <label className="t-modal-field"><span>Notes</span>
            <input type="text" value={f.notes} onChange={(e) => set('notes', e.target.value)} /></label>
          {err && <div className="t-login-error">{err}</div>}
        </div>
        <div className="t-modal-foot">
          <button className="t-btn" onClick={onClose}>Cancel</button>
          <button className="t-btn solid" onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Create booking'}</button>
        </div>
      </div>
    </div>
  );
}

// ---- Staff availability (unavailable blocks) ----
function Availability({ isAdmin, staff, range }) {
  const [staffId, setStaffId] = useState('');
  const [blocks, setBlocks] = useState([]);
  const [form, setForm] = useState({ day: iso(new Date()), start_time: '12:00', end_time: '13:00', reason: '' });
  const [err, setErr] = useState('');
  const [confirmNode, confirm] = useConfirm();

  const load = useCallback(() => {
    setErr('');
    wp.unavailable(range.from, range.to, isAdmin && staffId ? staffId : '')
      .then((d) => setBlocks(d.blocks || [])).catch((e) => { setBlocks([]); setErr(e.message || String(e)); });
  }, [isAdmin, staffId, range.from, range.to]);
  useEffect(() => { load(); }, [load]);

  const staffName = (id) => (staff.find((s) => s.id === id) || {}).name || `#${id}`;
  const add = async () => {
    setErr('');
    try {
      await wp.unavailableBlock({ staff_id: isAdmin ? (staffId ? Number(staffId) : undefined) : undefined,
        day: form.day, start_time: form.start_time, end_time: form.end_time, reason: form.reason });
      setForm((f) => ({ ...f, reason: '' })); load();
    } catch (e) { setErr(e.message || String(e)); }
  };
  const del = async (b) => {
    if (!(await confirm({ title: 'Clear block', message: `Clear the ${b.day} ${b.start_time}–${b.end_time} block?`, confirmLabel: 'Clear' }))) return;
    try { await wp.unavailableDelete(b.id); load(); } catch (e) { setErr(e.message || String(e)); }
  };

  return (
    <div className="t-table-wrap">
      <div className="t-viewbar" style={{ gap: 8, flexWrap: 'wrap' }}>
        {isAdmin && (
          <label className="t-chip-btn" style={{ gap: 4 }}>Staff
            <select className="t-inline-date" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
              <option value="">— all staff —</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></label>
        )}
        {!isAdmin && <span className="t-cell-muted" style={{ padding: '0 8px' }}>Your own availability</span>}
      </div>

      <div className="t-widget-card" style={{ margin: 12 }}>
        <div className="t-dial-callrow" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="t-modal-field"><span>Date</span><input type="date" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} /></label>
          <label className="t-modal-field"><span>From</span><input type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></label>
          <label className="t-modal-field"><span>To</span><input type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} /></label>
          <label className="t-modal-field" style={{ flex: 1 }}><span>Reason</span><input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Lunch, PTO…" /></label>
          <button className="t-btn solid" onClick={add} disabled={isAdmin && !staffId}><IconBan size={14} />Block time</button>
        </div>
        {isAdmin && !staffId && <div className="t-cell-muted" style={{ fontSize: 13, marginTop: 4 }}>Pick a staff member to block their time.</div>}
        {err && <div className="t-login-error" style={{ marginTop: 6 }}>{err}</div>}
      </div>

      {blocks.length === 0 ? <div className="t-empty">No unavailable blocks in this range.</div> : (
        <table className="t-table">
          <thead><tr><th>Date</th><th>From</th><th>To</th>{isAdmin && !staffId && <th>Staff</th>}<th>Reason</th><th></th></tr></thead>
          <tbody>
            {blocks.map((b) => (
              <tr key={b.id}>
                <td>{b.day}</td><td className="t-cell-muted">{b.start_time}</td><td className="t-cell-muted">{b.end_time}</td>
                {isAdmin && !staffId && <td>{staffName(b.staff_id)}</td>}
                <td>{b.reason || '—'}</td>
                <td><button className="t-icon-btn" title="Clear block" onClick={() => del(b)}><IconTrash size={15} stroke={2} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {confirmNode}
    </div>
  );
}

export function Bookings() {
  const { data: identity } = useGetIdentity();
  const isAdmin = !!identity?.is_admin;
  const [tab, setTab] = useState('mine'); // 'mine' | 'all' | 'avail'
  const [range, setRange] = useState(defaultRange());
  const [rows, setRows] = useState([]);
  const [staff, setStaff] = useState([]);
  const [modal, setModal] = useState(false);
  const [err, setErr] = useState('');

  const admin = tab === 'all';

  const load = useCallback(() => {
    if (tab === 'avail') return;
    setErr('');
    const call = admin ? wp.bookingsAdmin(range.from, range.to) : wp.bookingsMine(range.from, range.to);
    call.then((d) => setRows(d.bookings || [])).catch((e) => { setRows([]); setErr(e.message || String(e)); });
  }, [admin, tab, range.from, range.to]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { wp.get('/staff?range=[0,199]&sort=["name","ASC"]').then(setStaff).catch(() => setStaff([])); }, []);

  const cancel = async (b) => {
    try { if (admin) await wp.bookingAdminRemove(b.id); else await wp.bookingCancelMine(b.id); load(); }
    catch (e) { setErr(e.message || String(e)); }
  };

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object"><IconCalendarEvent size={16} stroke={2} />Bookings</span>
          <span className="t-bc-sep">{' / '}</span>
        </div>
        <div className="t-record-title">{tab === 'avail' ? 'Availability' : admin ? 'All bookings' : 'My bookings'}</div>
        <div className="t-spacer" />
        {tab !== 'avail' && <button className="t-btn solid" onClick={() => setModal(true)}><IconPlus size={14} stroke={2} />New booking</button>}
        <ThemeToggle /><UserMenu />
      </div>

      <div className="t-viewbar">
        <button className={'t-view-tab' + (tab === 'mine' ? ' active' : '')} onClick={() => setTab('mine')}>My bookings</button>
        {isAdmin && <button className={'t-view-tab' + (tab === 'all' ? ' active' : '')} onClick={() => setTab('all')}>All bookings</button>}
        <button className={'t-view-tab' + (tab === 'avail' ? ' active' : '')} onClick={() => setTab('avail')}>Availability</button>
        <div className="t-spacer" />
        <label className="t-chip-btn" style={{ gap: 4 }}>From
          <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className="t-inline-date" /></label>
        <label className="t-chip-btn" style={{ gap: 4 }}>To
          <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className="t-inline-date" /></label>
      </div>

      {tab === 'avail' ? <Availability isAdmin={isAdmin} staff={staff} range={range} /> : (
      <div className="t-table-wrap">
        {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}
        {rows.length === 0 ? <div className="t-empty">No bookings in this range.</div> : (
          <table className="t-table">
            <thead><tr>
              <th>Date</th><th>Time</th><th>Title</th>{admin && <th>Who</th>}<th>Client</th><th>Phone</th><th>Length</th><th></th>
            </tr></thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td>{b.day}</td>
                  <td><span className="t-cell-muted"><IconClock size={13} stroke={2} style={{ verticalAlign: '-2px', marginRight: 4 }} />{b.time}</span></td>
                  <td className="t-cell-primary">{b.title || '—'}</td>
                  {admin && <td>{b.employee_name || b.username}</td>}
                  <td>{b.client_business || b.client_contact || '—'}</td>
                  <td className="t-cell-muted">{b.phone || '—'}</td>
                  <td className="t-cell-muted">{b.duration_min}m</td>
                  <td><button className="t-icon-btn" title="Cancel booking" onClick={() => cancel(b)}><IconTrash size={15} stroke={2} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      )}

      {modal && <BookingModal admin={admin} staff={staff} onClose={() => setModal(false)} onSaved={() => { setModal(false); load(); }} />}
    </>
  );
}
