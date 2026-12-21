import { useState, useEffect, useCallback } from 'react';
import { IconPlus, IconKey, IconRefresh, IconUserOff, IconUserCheck } from '@tabler/icons-react';
import { AdminHeader, useAdminGate, SecretBanner } from '../components/AdminPage';
import { useConfirm, usePrompt } from '../components/Dialogs';
import { CreateModal } from '../components/CreateModal';
import { workspaceProvider as wp } from '../workspaceProvider';

export function AdminAdmins() {
  const me = useAdminGate();
  const [data, setData] = useState({ admins: [], me: {} });
  const [err, setErr] = useState('');
  const [secret, setSecret] = useState(null);
  const [create, setCreate] = useState(false);
  const [confirmNode, confirm] = useConfirm();
  const [promptNode, prompt] = usePrompt();

  const load = useCallback(() => {
    wp.adminGet('admins').then(setData).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => { if (me) load(); }, [me, load]);
  if (!me) return <div className="t-loading">Loading…</div>;

  const run = (body) => async () => { setErr(''); try { const r = await wp.adminPost('admins', body); load(); return r; } catch (e) { setErr(e.message); throw e; } };

  const onCreate = async (vals) => {
    const name = (vals.name || '').trim(); const username = (vals.username || '').trim().toLowerCase();
    const r = await wp.adminPost('admins', { action: 'create', name, username });
    setSecret({ label: 'Admin password', username: r.username, password: r.password });
    setCreate(false); load();
  };
  const regenerate = async (a) => {
    if (!(await confirm({ title: 'Regenerate password', message: `Generate a new password for ${a.username}? Their current sessions end.`, confirmLabel: 'Regenerate', danger: false }))) return;
    const r = await run({ action: 'regenerate', username: a.username })();
    if (r.password) setSecret({ label: 'New admin password', username: a.username, password: r.password });
  };
  const setPassword = async (a) => {
    const pw = await prompt({ title: `Set password — ${a.username}`, label: 'New password (min 10 chars)', placeholder: '••••••••••' });
    if (!pw) return;
    try { await wp.adminPost('admins', { action: 'password', username: a.username, password: pw }); load(); }
    catch (e) { setErr(e.message); }
  };
  const deactivate = async (a) => {
    if (!(await confirm({ title: 'Deactivate admin', message: `Deactivate ${a.username}? They can't sign in until reactivated.`, confirmLabel: 'Deactivate' }))) return;
    run({ action: 'deactivate', username: a.username })().catch(() => {});
  };

  return (
    <>
      <AdminHeader title="Admins" actions={<button className="t-btn solid" onClick={() => setCreate(true)}><IconPlus size={14} stroke={2} />New admin</button>} />
      <SecretBanner secret={secret} onDismiss={() => setSecret(null)} />
      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}
      <div className="t-table-wrap">
        <table className="t-table">
          <thead><tr><th>Username</th><th>Name</th><th>Status</th><th>Created by</th><th>Last login</th><th></th></tr></thead>
          <tbody>
            {data.admins.map((a) => (
              <tr key={a.id}>
                <td className="t-cell-primary">{a.username}{a.username === data.me.username ? ' (you)' : ''}</td>
                <td>{a.name}</td>
                <td className="t-cell-muted">{a.active ? 'Active' : 'Deactivated'}</td>
                <td className="t-cell-muted">{a.created_by || '—'}</td>
                <td className="t-cell-muted">{a.last_login ? String(a.last_login).slice(0, 16) : '—'}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="t-icon-btn" title="Set password" onClick={() => setPassword(a)}><IconKey size={15} /></button>
                  <button className="t-icon-btn" title="Regenerate password" onClick={() => regenerate(a)}><IconRefresh size={15} /></button>
                  {a.active
                    ? <button className="t-icon-btn" title="Deactivate" onClick={() => deactivate(a)} disabled={a.username === data.me.username}><IconUserOff size={15} /></button>
                    : <button className="t-icon-btn" title="Reactivate" onClick={() => run({ action: 'reactivate', username: a.username })().catch(() => {})}><IconUserCheck size={15} /></button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <CreateModal title="New admin" open={create} fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'username', label: 'Username', placeholder: '3-32 letters, numbers, . _ -', required: true },
      ]} onClose={() => setCreate(false)} onSubmit={onCreate} />
      {confirmNode}{promptNode}
    </>
  );
}
