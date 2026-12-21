import { useState, useEffect } from 'react';
import { AdminHeader, useAdminGate } from '../components/AdminPage';
import { workspaceProvider as wp } from '../workspaceProvider';

// Lead categories are backend/CLI-managed in the real CRM — read-only over HTTP. This page mirrors
// that: it lists active + archived categories and explains that edits happen on the backend.
export function AdminCategories() {
  const me = useAdminGate();
  const [cats, setCats] = useState([]);
  const [err, setErr] = useState('');
  useEffect(() => { if (me) wp.adminGet('categories').then((d) => setCats(d.categories || [])).catch((e) => setErr(e.message)); }, [me]);
  if (!me) return <div className="t-loading">Loading…</div>;
  return (
    <>
      <AdminHeader title="Lead categories" />
      <p className="t-admin-note">The partner kinds leads are grouped by. These are managed from the backend CLI (read-only here).</p>
      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}
      <div className="t-table-wrap">
        <table className="t-table">
          <thead><tr><th>#</th><th>Key</th><th>Label</th><th>Status</th></tr></thead>
          <tbody>
            {cats.map((c) => (
              <tr key={c.id}>
                <td className="t-cell-muted">{c.position}</td>
                <td className="t-cell-primary">{c.key}</td>
                <td>{c.label}</td>
                <td className="t-cell-muted">{c.archived ? 'Archived' : 'Active'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
