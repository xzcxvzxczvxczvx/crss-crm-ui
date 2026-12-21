import { useState, useEffect, useCallback } from 'react';
import { IconPlus, IconKey, IconArchive, IconArchiveOff, IconChevronRight, IconChevronDown, IconX } from '@tabler/icons-react';
import { AdminHeader, useAdminGate, SecretBanner } from '../components/AdminPage';
import { useConfirm } from '../components/Dialogs';
import { CreateModal } from '../components/CreateModal';
import { workspaceProvider as wp } from '../workspaceProvider';

const ROLES = [
  ['does_assigned', 'Assigned'],
  ['does_prospecting', 'Prospecting'],
  ['does_inbound', 'Inbound (closer)'],
  ['does_project_work', 'Project work'],
  ['is_project_manager', 'Project manager'],
];

export function AdminEmployees() {
  const me = useAdminGate();
  const [data, setData] = useState({ employees: [], archived: [], closers: [], executives: [], closerLinks: {}, workerCategories: {}, categories: [] });
  const [err, setErr] = useState('');
  const [secret, setSecret] = useState(null);
  const [create, setCreate] = useState(false);
  const [expanded, setExpanded] = useState('');
  const [confirmNode, confirm] = useConfirm();

  const load = useCallback(() => { wp.adminGet('employees').then(setData).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { if (me) load(); }, [me, load]);
  if (!me) return <div className="t-loading">Loading…</div>;

  const act = async (body) => { setErr(''); try { const r = await wp.adminPost('employees', body); load(); return r; } catch (e) { setErr(e.message); throw e; } };

  const onCreate = async (vals) => {
    const r = await wp.adminPost('employees', { action: 'create', name: (vals.name || '').trim(), username: (vals.username || '').trim().toLowerCase() });
    setSecret({ label: 'Worker password', username: r.username, password: r.password });
    setCreate(false); load();
  };
  const resetPw = async (e) => {
    if (!(await confirm({ title: 'Reset password', message: `Reset ${e.username}'s password? They're signed out everywhere.`, confirmLabel: 'Reset', danger: false }))) return;
    const r = await act({ action: 'reset_password', username: e.username }).catch(() => null);
    if (r?.password) setSecret({ label: 'New worker password', username: e.username, password: r.password });
  };
  const archive = async (e) => {
    if (!(await confirm({ title: 'Archive worker', message: `Archive ${e.username}? Their open leads return to the pool.`, confirmLabel: 'Archive' }))) return;
    act({ action: 'archive', username: e.username }).catch(() => {});
  };

  const Row = ({ e }) => {
    const open = expanded === e.username;
    const links = data.closerLinks[e.username] || [];
    const wc = data.workerCategories[e.username] || {};
    return (
      <>
        <tr>
          <td className="t-cell-primary" style={{ cursor: 'pointer' }} onClick={() => setExpanded(open ? '' : e.username)}>
            {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />} {e.name} <span className="t-cell-muted">{e.username}</span>
          </td>
          {ROLES.map(([k]) => (
            <td key={k} style={{ textAlign: 'center' }}>
              <input type="checkbox" className="t-checkbox" checked={!!e[k]} onChange={(ev) => act({ action: 'set_work', username: e.username, [k]: ev.target.checked })} />
            </td>
          ))}
          <td style={{ textAlign: 'center' }}>
            <input type="checkbox" className="t-checkbox" checked={!!e.is_executive} onChange={(ev) => act({ action: 'set_executive', username: e.username, executive: ev.target.checked })} />
          </td>
          <td>
            <select className="t-input" value={e.manager_username || ''} onChange={(ev) => {
              const v = ev.target.value;
              if (!v) { if (e.manager_username) act({ action: 'team_remove', username: e.manager_username, member: e.username }); }
              else act({ action: 'team_add', username: v, member: e.username });
            }}>
              <option value="">— none —</option>
              {data.executives.filter((x) => x.username !== e.username).map((x) => <option key={x.username} value={x.username}>{x.name}</option>)}
            </select>
          </td>
          <td style={{ whiteSpace: 'nowrap' }}>
            <button className="t-icon-btn" title="Reset password" onClick={() => resetPw(e)}><IconKey size={15} /></button>
            <button className="t-icon-btn" title="Archive" onClick={() => archive(e)}><IconArchive size={15} /></button>
          </td>
        </tr>
        {open && (
          <tr><td colSpan={ROLES.length + 4}>
            <div className="t-admin-grid">
              <div className="t-widget-card"><div className="t-widget-head">Send-to-closer links</div>
                <div className="t-widget-body">
                  {links.length === 0 ? <div className="t-empty">No linked closers.</div> : links.map((c) => (
                    <span key={c} className="t-chip-btn" style={{ marginRight: 6 }}>{c}
                      <button className="t-icon-btn" title="Unlink" onClick={() => act({ action: 'unlink_closer', username: e.username, closer: c })}><IconX size={13} /></button>
                    </span>
                  ))}
                  <div style={{ marginTop: 8 }}>
                    <select className="t-input" defaultValue="" onChange={(ev) => { if (ev.target.value) { act({ action: 'link_closer', username: e.username, closer: ev.target.value }); ev.target.value = ''; } }}>
                      <option value="">+ link a closer…</option>
                      {data.closers.filter((c) => c.username !== e.username && !links.includes(c.username)).map((c) => <option key={c.username} value={c.username}>{c.name} ({c.username})</option>)}
                    </select>
                  </div>
                </div>
              </div>
              <div className="t-widget-card"><div className="t-widget-head">Category access</div>
                <div className="t-widget-body t-chklist">
                  {data.categories.map((c) => (
                    <label key={c.key}>
                      <input type="checkbox" className="t-checkbox" checked={wc[c.key] !== false}
                        onChange={(ev) => act({ action: 'set_category', username: e.username, key: c.key, enabled: ev.target.checked })} />
                      {c.label}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </td></tr>
        )}
      </>
    );
  };

  return (
    <>
      <AdminHeader title="Employees" actions={<button className="t-btn solid" onClick={() => setCreate(true)}><IconPlus size={14} stroke={2} />New worker</button>} />
      <SecretBanner secret={secret} onDismiss={() => setSecret(null)} />
      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}
      <div className="t-table-wrap">
        <table className="t-table">
          <thead><tr>
            <th>Worker</th>{ROLES.map(([k, l]) => <th key={k} style={{ textAlign: 'center' }}>{l}</th>)}
            <th style={{ textAlign: 'center' }}>Exec</th><th>Reports to</th><th></th>
          </tr></thead>
          <tbody>
            {data.employees.map((e) => <Row key={e.username} e={e} />)}
          </tbody>
        </table>
      </div>

      {data.archived.length > 0 && (
        <>
          <p className="t-admin-note" style={{ marginTop: 16 }}>Archived workers</p>
          <div className="t-table-wrap">
            <table className="t-table">
              <thead><tr><th>Worker</th><th>Archived</th><th></th></tr></thead>
              <tbody>
                {data.archived.map((e) => (
                  <tr key={e.username}>
                    <td className="t-cell-primary">{e.name} <span className="t-cell-muted">{e.username}</span></td>
                    <td className="t-cell-muted">{e.archived_at ? String(e.archived_at).slice(0, 16) : ''}</td>
                    <td><button className="t-btn" onClick={() => act({ action: 'restore', username: e.username })}><IconArchiveOff size={14} stroke={2} />Restore</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <CreateModal title="New worker" open={create} fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'username', label: 'Username', placeholder: '3-32 letters, numbers, . _ -', required: true },
      ]} onClose={() => setCreate(false)} onSubmit={onCreate} />
      {confirmNode}
    </>
  );
}
