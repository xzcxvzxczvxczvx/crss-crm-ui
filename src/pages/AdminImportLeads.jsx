import { useState, useEffect } from 'react';
import { IconUpload } from '@tabler/icons-react';
import { AdminHeader, useAdminGate } from '../components/AdminPage';
import { workspaceProvider as wp } from '../workspaceProvider';

const SAMPLE = `[
  { "business": "Acme Co", "website": "https://acme.com", "city": "Austin", "phone": "512-555-0000", "owner_name": "Pat Lee", "niche": "Roofing" }
]`;

// Admin-only bulk lead import. Paste a JSON array of lead objects, pick the dataset + category, submit.
// Upsert is keyed on (website|business) within the dataset; batch cap 2000 (mirrors admin-import-leads.js).
export function AdminImportLeads() {
  const me = useAdminGate();
  const [cats, setCats] = useState([]);
  const [dataset, setDataset] = useState('');
  const [category, setCategory] = useState('business');
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (me) wp.adminGet('categories').then((d) => setCats((d.categories || []).filter((c) => !c.archived))).catch(() => {}); }, [me]);
  if (!me) return <div className="t-loading">Loading…</div>;

  const submit = async () => {
    setErr(''); setResult(null);
    let leads;
    try { leads = JSON.parse(text); } catch { setErr('The leads box must be valid JSON (an array of objects).'); return; }
    if (!Array.isArray(leads)) { setErr('The JSON must be an array of lead objects.'); return; }
    if (!dataset.trim()) { setErr('A dataset name is required.'); return; }
    setBusy(true);
    try {
      const r = await wp.adminPost('import-leads', { dataset: dataset.trim(), lead_category: category, leads });
      setResult(r);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  return (
    <>
      <AdminHeader title="Lead import" />
      <p className="t-admin-note">Paste a JSON array of leads. Upsert keys on website (or business) within the dataset. Max 2000 per batch.</p>
      {err && <div className="t-login-error" style={{ margin: 12 }}>{err}</div>}
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 720 }}>
        <label className="t-modal-field"><span>Dataset</span>
          <input className="t-input" value={dataset} onChange={(e) => setDataset(e.target.value)} placeholder="e.g. roofing-dec-2026" /></label>
        <label className="t-modal-field"><span>Category</span>
          <select className="t-input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {cats.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select></label>
        <label className="t-modal-field"><span>Leads (JSON array)</span>
          <textarea className="t-edit-textarea" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={SAMPLE} /></label>
        <div><button className="t-btn solid" onClick={submit} disabled={busy}><IconUpload size={14} stroke={2} />{busy ? 'Importing…' : 'Import leads'}</button></div>
        {result && (
          <div className="t-widget-card"><div className="t-widget-head">Import result</div>
            <div className="t-widget-body">
              <div className="t-field-row"><div className="t-field-label"><span>Inserted</span></div><div className="t-field-value">{result.inserted}</div></div>
              <div className="t-field-row"><div className="t-field-label"><span>Updated</span></div><div className="t-field-value">{result.updated}</div></div>
              <div className="t-field-row"><div className="t-field-label"><span>Skipped</span></div><div className="t-field-value">{result.skipped}</div></div>
              <div className="t-field-row"><div className="t-field-label"><span>Errors</span></div><div className="t-field-value">{result.errors?.length || 0}</div></div>
              {result.errors?.length > 0 && <pre className="t-admin-note" style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{result.errors.slice(0, 20).map((e) => `#${e.index}: ${e.error}`).join('\n')}</pre>}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
