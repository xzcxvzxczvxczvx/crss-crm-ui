import { useState, useEffect, useCallback } from 'react';
import { AdminHeader, useAdminGate } from '../components/AdminPage';
import { workspaceProvider as wp } from '../workspaceProvider';

// A rep's per-category lead-refill settings (amount per load + on/off; agency may set an industry).
// Mirrors admin-refill.js: single-category save, "amount for all" and a proportional plan save.
export function AdminRefill() {
  const me = useAdminGate();
  const [workers, setWorkers] = useState([]);
  const [u, setU] = useState('');
  const [plan, setPlan] = useState({ total: 0, categories: [], industries: [] });
  const [all, setAll] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');

  useEffect(() => { if (me) wp.adminGet('employees').then((d) => setWorkers([...(d.employees || [])])).catch((e) => setErr(e.message)); }, [me]);
  const load = useCallback((uu) => { if (!uu) return; wp.adminGet('refill', '?u=' + encodeURIComponent(uu)).then(setPlan).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { if (u) load(u); }, [u, load]);
  if (!me) return <div className="t-loading">Loading…</div>;

  const flash = (m) => { setOk(m); setTimeout(() => setOk(''), 2500); };
  const saveCat = async (c, patch) => {
    setErr('');
    try {
      await wp.adminPost('refill', { username: u, key: c.key, amount: patch.amount ?? c.amount, enabled: patch.enabled ?? c.enabled, industry_id: patch.industry_id ?? c.industry_id });
      load(u); flash('Saved ✓');
    } catch (e) { setErr(e.message); }
  };
  const saveAll = async () => {
    const amount = Math.round(Number(all));
    if (!(amount > 0)) { setErr('Enter a positive amount.'); return; }
    setErr('');
    try { await wp.adminPost('refill', { username: u, amount }); load(u); flash('Set on every category ✓'); setAll(''); } catch (e) { setErr(e.message); }
  };

  return (
    <>
      <AdminHeader title="Lead refill" />
      <p className="t-admin-note">Per-worker, per-category lead-load settings: how many leads a load pulls and whether it's on.</p>
      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}
      {ok && <div className="t-admin-note" style={{ color: 'var(--t-color-green, green)' }}>{ok}</div>}
      <div className="t-viewbar">
        <label className="t-chip-btn" style={{ gap: 4 }}>Worker
          <select className="t-input" style={{ height: 24 }} value={u} onChange={(e) => setU(e.target.value)}>
            <option value="">— pick a worker —</option>
            {workers.map((w) => <option key={w.username} value={w.username}>{w.name} ({w.username})</option>)}
          </select></label>
        {u && <>
          <label className="t-chip-btn" style={{ gap: 4 }}>Amount for all
            <input className="t-input" style={{ height: 24, width: 70 }} type="number" value={all} onChange={(e) => setAll(e.target.value)} /></label>
          <button className="t-btn" onClick={saveAll}>Apply to all</button>
          <div className="t-spacer" />
          <span className="t-cell-muted">Total/load: {plan.total}</span>
        </>}
      </div>
      {u && (
        <div className="t-table-wrap">
          <table className="t-table">
            <thead><tr><th>Category</th><th>On</th><th>Amount / load</th><th>Industry (agency)</th></tr></thead>
            <tbody>
              {plan.categories.map((c) => (
                <tr key={c.key}>
                  <td className="t-cell-primary">{c.label}</td>
                  <td><input type="checkbox" className="t-checkbox" checked={!!c.enabled} onChange={(e) => saveCat(c, { enabled: e.target.checked })} /></td>
                  <td>
                    <input className="t-input" style={{ width: 80 }} type="number" defaultValue={c.amount}
                      onBlur={(e) => { const v = Math.round(Number(e.target.value)); if (v !== c.amount) saveCat(c, { amount: v }); }} />
                  </td>
                  <td>
                    {c.key === 'agency' ? (
                      <select className="t-input" value={c.industry_id || ''} onChange={(e) => saveCat(c, { industry_id: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">— any —</option>
                        {(plan.industries || []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                      </select>
                    ) : <span className="t-cell-muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
