import { useState, useEffect, useCallback } from 'react';
import { IconPlus, IconPencil, IconTrash } from '@tabler/icons-react';
import { AdminHeader, useAdminGate } from '../components/AdminPage';
import { useConfirm, usePrompt } from '../components/Dialogs';
import { CreateModal } from '../components/CreateModal';
import { workspaceProvider as wp } from '../workspaceProvider';

export function AdminHiring() {
  const me = useAdminGate();
  const [hires, setHires] = useState([]);
  const [err, setErr] = useState('');
  const [create, setCreate] = useState(false);
  const [confirmNode, confirm] = useConfirm();
  const [promptNode, prompt] = usePrompt();

  const load = useCallback(() => { wp.adminGet('hiring').then((d) => setHires(d.hires || [])).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { if (me) load(); }, [me, load]);
  if (!me) return <div className="t-loading">Loading…</div>;

  const onCreate = async (vals) => { await wp.adminPost('hiring', { name: vals.name, notes: vals.notes || '' }); setCreate(false); load(); };
  const editName = async (h) => {
    const name = await prompt({ title: 'Edit name', label: 'Name', initial: h.name });
    if (name == null || name === h.name) return;
    try { await wp.adminPost('hiring', { action: 'update', id: h.id, name, notes: h.notes || '' }); load(); } catch (e) { setErr(e.message); }
  };
  const editNotes = async (h) => {
    const notes = await prompt({ title: 'Edit notes', label: 'Notes', initial: h.notes || '', multiline: true, allowEmpty: true });
    if (notes == null) return;
    try { await wp.adminPost('hiring', { action: 'update', id: h.id, name: h.name, notes }); load(); } catch (e) { setErr(e.message); }
  };
  const remove = async (h) => {
    if (!(await confirm({ title: 'Remove candidate', message: `Remove "${h.name}" from the hiring list?`, confirmLabel: 'Remove' }))) return;
    try { await wp.adminPost('hiring', { action: 'delete', id: h.id }); load(); } catch (e) { setErr(e.message); }
  };

  return (
    <>
      <AdminHeader title="Hiring" actions={<button className="t-btn solid" onClick={() => setCreate(true)}><IconPlus size={14} stroke={2} />Add candidate</button>} />
      <p className="t-admin-note">People being considered — a name and free-text notes.</p>
      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}
      <div className="t-table-wrap">
        {hires.length === 0 ? <div className="t-empty">No candidates yet.</div> : (
          <table className="t-table">
            <thead><tr><th>Name</th><th>Notes</th><th>Added by</th><th></th></tr></thead>
            <tbody>
              {hires.map((h) => (
                <tr key={h.id}>
                  <td className="t-cell-primary">{h.name}</td>
                  <td className="t-cell-muted" style={{ whiteSpace: 'pre-wrap', maxWidth: 420 }}>{h.notes || '—'}</td>
                  <td className="t-cell-muted">{h.created_by || '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="t-icon-btn" title="Edit name" onClick={() => editName(h)}><IconPencil size={15} /></button>
                    <button className="t-icon-btn" title="Edit notes" onClick={() => editNotes(h)}><IconPencil size={15} style={{ opacity: 0.6 }} /></button>
                    <button className="t-icon-btn" title="Remove" onClick={() => remove(h)}><IconTrash size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <CreateModal title="Add candidate" open={create} fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'notes', label: 'Notes' },
      ]} onClose={() => setCreate(false)} onSubmit={onCreate} />
      {confirmNode}{promptNode}
    </>
  );
}
