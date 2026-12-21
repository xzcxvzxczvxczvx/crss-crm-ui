import { useState, useEffect, useCallback, useRef } from 'react';
import {
  IconFolder, IconFolderPlus, IconFile, IconUpload, IconTrash, IconPencil,
  IconDownload, IconChevronRight, IconChevronDown, IconFolders,
} from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { useConfirm, usePrompt, useChoose } from '../components/Dialogs';
import { workspaceProvider as wp } from '../workspaceProvider';

const ALLOWED = 'pdf, doc, docx, png, jpg, txt';
const fmtSize = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function Contracts() {
  const [tree, setTree] = useState({ nodes: [], files: [] });
  const [sel, setSel] = useState(null);       // selected node id (null = root)
  const [expanded, setExpanded] = useState({});
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const fileInput = useRef(null);
  const [confirmNode, confirm] = useConfirm();
  const [promptNode, prompt] = usePrompt();
  const [chooseNode, choose] = useChoose();

  const load = useCallback(() => {
    setErr('');
    wp.contractsTree().then((d) => setTree({ nodes: d.nodes || [], files: d.files || [] })).catch((e) => setErr(e.message || String(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  const childrenOf = (pid) => tree.nodes.filter((n) => (n.parent_id == null ? null : n.parent_id) === pid);
  const filesOf = (pid) => tree.files.filter((f) => f.node_id === pid);

  const flash = (m) => { setOk(m); setTimeout(() => setOk(''), 2500); };
  const guard = (fn) => async (...a) => { setErr(''); try { await fn(...a); load(); } catch (e) { setErr(e.message || String(e)); } };

  // descendants of a node (so we never offer to move a folder into itself/its own subtree)
  const descendantIds = (id) => {
    const out = new Set([id]);
    let added = true;
    while (added) {
      added = false;
      for (const n of tree.nodes) {
        if (n.parent_id != null && out.has(n.parent_id) && !out.has(n.id)) { out.add(n.id); added = true; }
      }
    }
    return out;
  };

  const createFolder = guard(async (parentId) => {
    const name = await prompt({ title: parentId ? 'New subfolder' : 'New folder', label: parentId ? 'Name (inside the selected folder)' : 'Name (at root)', placeholder: 'Folder name' });
    if (!name) return;
    await wp.contractNode({ action: 'create', name, parent_id: parentId });
    flash('Folder created ✓');
  });
  const renameFolder = guard(async (node) => {
    const name = await prompt({ title: 'Rename folder', label: 'Folder name', initial: node.name });
    if (!name || name === node.name) return;
    await wp.contractNode({ action: 'rename', id: node.id, name });
    flash('Renamed ✓');
  });
  const moveFolder = guard(async (node) => {
    const blocked = descendantIds(node.id);
    const options = [
      { value: '__root__', label: 'Root' },
      ...tree.nodes.filter((n) => !blocked.has(n.id)).map((n) => ({ value: n.id, label: n.name })),
    ];
    const dest = await choose({ title: `Move "${node.name}" into…`, options });
    if (dest === undefined) return;
    await wp.contractNode({ action: 'move', id: node.id, parent_id: dest === '__root__' ? null : Number(dest) });
    flash('Moved ✓');
  });
  const deleteFolder = guard(async (node) => {
    try {
      await wp.contractNode({ action: 'delete', id: node.id });
    } catch (e) {
      if (/not empty/i.test(e.message) && await confirm({ title: 'Delete folder', message: `"${node.name}" is not empty — delete it and everything inside?`, confirmLabel: 'Delete all' })) {
        await wp.contractNode({ action: 'delete', id: node.id, confirm: true });
      } else throw e;
    }
    if (sel === node.id) setSel(null);
    flash('Deleted ✓');
  });
  const renameFile = guard(async (file) => {
    const name = await prompt({ title: 'Rename file', label: 'Filename', initial: file.filename });
    if (!name || name === file.filename) return;
    await wp.contractFile({ action: 'rename', id: file.id, name });
    flash('Renamed ✓');
  });
  const deleteFile = guard(async (file) => {
    if (!(await confirm({ title: 'Delete file', message: `Delete "${file.filename}"?`, confirmLabel: 'Delete' }))) return;
    await wp.contractFile({ action: 'delete', id: file.id });
    flash('Deleted ✓');
  });
  const download = async (file) => { setErr(''); try { await wp.contractDownload(file.id, file.filename); } catch (e) { setErr(e.message || String(e)); } };

  const onUpload = guard(async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (sel == null) { setErr('Pick a folder to upload into first.'); return; }
    if (file.size > 4 * 1024 * 1024) { setErr('File too large (4 MB max)'); return; }
    const b64 = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(',')[1] || '');
      r.onerror = rej; r.readAsDataURL(file);
    });
    await wp.contractUpload(sel, file.name, b64);
    flash('Uploaded ✓');
  });

  const Node = ({ node, depth }) => {
    const kids = childrenOf(node.id);
    const isOpen = !!expanded[node.id];
    return (
      <div>
        <div className={'t-tree-row' + (sel === node.id ? ' sel' : '')} style={{ paddingLeft: 8 + depth * 16 }} onClick={() => setSel(node.id)}>
          <span className="t-tree-caret" onClick={(e) => { e.stopPropagation(); setExpanded((x) => ({ ...x, [node.id]: !isOpen })); }}>
            {kids.length ? (isOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />) : <span style={{ width: 14, display: 'inline-block' }} />}
          </span>
          <IconFolder size={15} stroke={2} />
          <span className="t-tree-name">{node.name}</span>
          <span className="t-tree-actions" onClick={(e) => e.stopPropagation()}>
            <button className="t-icon-btn" title="New subfolder" onClick={() => createFolder(node.id)}><IconFolderPlus size={14} /></button>
            <button className="t-icon-btn" title="Rename" onClick={() => renameFolder(node)}><IconPencil size={14} /></button>
            <button className="t-icon-btn" title="Move" onClick={() => moveFolder(node)}><IconFolders size={14} /></button>
            <button className="t-icon-btn" title="Delete" onClick={() => deleteFolder(node)}><IconTrash size={14} /></button>
          </span>
        </div>
        {isOpen && kids.map((k) => <Node key={k.id} node={k} depth={depth + 1} />)}
      </div>
    );
  };

  const roots = childrenOf(null);
  const shownFiles = sel == null ? [] : filesOf(sel);

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object"><IconFile size={16} stroke={2} />Contracts</span>
          <span className="t-bc-sep">{' / '}</span>
        </div>
        <div className="t-record-title">Contract files</div>
        <div className="t-spacer" />
        {ok && <span className="t-settings-ok">{ok}</span>}
        <button className="t-btn" onClick={() => createFolder(null)}><IconFolderPlus size={14} stroke={2} />New folder</button>
        <ThemeToggle /><UserMenu />
      </div>

      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}

      <div className="t-split">
        <div className="t-split-left">
          <div className="t-split-head">Folders</div>
          <div className={'t-tree-row' + (sel == null ? ' sel' : '')} style={{ paddingLeft: 8 }} onClick={() => setSel(null)}>
            <span style={{ width: 14, display: 'inline-block' }} /><IconFolder size={15} stroke={2} /><span className="t-tree-name">Root</span>
          </div>
          {roots.map((n) => <Node key={n.id} node={n} depth={0} />)}
          {roots.length === 0 && <div className="t-empty" style={{ padding: 12 }}>No folders yet.</div>}
        </div>

        <div className="t-split-right">
          <div className="t-split-head">
            Files {sel == null ? '(select a folder)' : ''}
            <div className="t-spacer" />
            <button className="t-btn" disabled={sel == null} onClick={() => fileInput.current && fileInput.current.click()}><IconUpload size={14} stroke={2} />Upload</button>
            <input ref={fileInput} type="file" style={{ display: 'none' }} onChange={onUpload} />
          </div>
          <p className="t-settings-note" style={{ padding: '0 12px' }}>Allowed: {ALLOWED}. Max 4 MB.</p>
          {sel != null && shownFiles.length === 0 && <div className="t-empty" style={{ padding: 12 }}>No files in this folder.</div>}
          {shownFiles.length > 0 && (
            <table className="t-table">
              <thead><tr><th>Filename</th><th>Type</th><th>Size</th><th>Uploaded by</th><th></th></tr></thead>
              <tbody>
                {shownFiles.map((f) => (
                  <tr key={f.id}>
                    <td className="t-cell-primary"><IconFile size={14} stroke={2} />{f.filename}</td>
                    <td className="t-cell-muted">{f.mime}</td>
                    <td className="t-cell-muted">{fmtSize(f.size_bytes)}</td>
                    <td className="t-cell-muted">{f.uploaded_by || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="t-icon-btn" title="Download" onClick={() => download(f)}><IconDownload size={15} /></button>
                      <button className="t-icon-btn" title="Rename" onClick={() => renameFile(f)}><IconPencil size={15} /></button>
                      <button className="t-icon-btn" title="Delete" onClick={() => deleteFile(f)}><IconTrash size={15} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {confirmNode}{promptNode}{chooseNode}
    </>
  );
}
