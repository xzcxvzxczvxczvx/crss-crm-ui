import { useState, useEffect } from 'react';
import { IconUsers } from '@tabler/icons-react';
import { AdminHeader, useAdminGate } from '../components/AdminPage';
import { workspaceProvider as wp } from '../workspaceProvider';

// Read-only admin view of every executive and their team's call stats (mirrors team.js, but admin-wide
// instead of the executive's own team). Team membership is edited on the Employees page.
export function AdminTeam() {
  const me = useAdminGate();
  const [data, setData] = useState({ executives: [] });
  const [err, setErr] = useState('');
  useEffect(() => { if (me) wp.adminGet('team').then(setData).catch((e) => setErr(e.message)); }, [me]);
  if (!me) return <div className="t-loading">Loading…</div>;

  return (
    <>
      <AdminHeader title="Team" />
      <p className="t-admin-note">Executives and the reps on their team. Assign members on the Employees page.</p>
      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {data.executives.length === 0 ? <div className="t-empty">No executives yet.</div> : data.executives.map((ex) => (
          <div key={ex.executive.username} className="t-widget-card">
            <div className="t-widget-head"><IconUsers size={16} stroke={2} style={{ marginRight: 6 }} />{ex.executive.name} <span className="t-cell-muted">· {ex.executive.username}</span></div>
            <div className="t-widget-body">
              {ex.members.length === 0 ? <div className="t-empty">No members.</div> : (
                <table className="t-table">
                  <thead><tr><th>Member</th><th>Dials (30d)</th><th>Contacts</th><th>Booked</th><th>Last login</th></tr></thead>
                  <tbody>
                    {ex.members.map((m) => (
                      <tr key={m.employee.username}>
                        <td className="t-cell-primary">{m.employee.name} <span className="t-cell-muted">{m.employee.username}</span></td>
                        <td>{m.crm?.last30?.dials ?? 0}</td>
                        <td>{m.crm?.last30?.contacts ?? 0}</td>
                        <td>{m.crm?.last30?.booked ?? 0}</td>
                        <td className="t-cell-muted">{m.employee.last_login ? String(m.employee.last_login).slice(0, 16) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
