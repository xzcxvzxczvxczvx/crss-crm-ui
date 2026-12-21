import { useState, useEffect, useCallback } from 'react';
import { AdminHeader, useAdminGate } from '../components/AdminPage';
import { workspaceProvider as wp } from '../workspaceProvider';

// Admin-wide read-only activity feed: portal/admin actions (audit_log) + CRM sale-cycle changes
// (stage_history), newest first, with actor / action / date filters (mirrors admin-activity.js).
export function AdminActivity() {
  const me = useAdminGate();
  const [events, setEvents] = useState([]);
  const [err, setErr] = useState('');
  const [f, setF] = useState({ actor: '', action: '', from: '', to: '' });

  const load = useCallback(() => {
    const qs = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => { if (v) qs.set(k, v); });
    qs.set('limit', '500');
    wp.adminGet('activity', '?' + qs.toString()).then((d) => setEvents(d.events || [])).catch((e) => setErr(e.message));
  }, [f]);
  useEffect(() => { if (me) load(); }, [me, load]);
  if (!me) return <div className="t-loading">Loading…</div>;

  const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
  return (
    <>
      <AdminHeader title="Activity log" />
      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}
      <div className="t-viewbar">
        <label className="t-chip-btn" style={{ gap: 4 }}>Actor
          <input className="t-input" style={{ height: 24 }} value={f.actor} onChange={(e) => set('actor', e.target.value)} placeholder="username" /></label>
        <label className="t-chip-btn" style={{ gap: 4 }}>Action
          <input className="t-input" style={{ height: 24 }} value={f.action} onChange={(e) => set('action', e.target.value)} placeholder="e.g. worker_created" /></label>
        <label className="t-chip-btn" style={{ gap: 4 }}>From
          <input type="date" className="t-inline-date" value={f.from} onChange={(e) => set('from', e.target.value)} /></label>
        <label className="t-chip-btn" style={{ gap: 4 }}>To
          <input type="date" className="t-inline-date" value={f.to} onChange={(e) => set('to', e.target.value)} /></label>
      </div>
      <div className="t-table-wrap">
        {events.length === 0 ? <div className="t-empty">No activity matches.</div> : (
          <table className="t-table">
            <thead><tr><th>When</th><th>Source</th><th>Actor</th><th>Action</th><th>Target</th></tr></thead>
            <tbody>
              {events.map((e, i) => (
                <tr key={i}>
                  <td className="t-cell-muted">{String(e.at).slice(0, 19).replace('T', ' ')}</td>
                  <td className="t-cell-muted">{e.source}</td>
                  <td className="t-cell-primary">{e.actor || '—'}</td>
                  <td>{e.action}</td>
                  <td className="t-cell-muted">{e.target || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
