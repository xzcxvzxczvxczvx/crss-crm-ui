import { useState, useEffect, useRef } from 'react';
import { IconX } from '@tabler/icons-react';

// A small Twenty-style create form shown in a modal. `fields` describes the inputs:
//   { name, label, type?: 'text'|'number'|'select'|'checkbox', options?, required?, placeholder? }
// onSubmit(values) returns a promise resolving to the created record (caller navigates to it).
export function CreateModal({ title, fields, open, onClose, onSubmit }) {
  const [values, setValues] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const firstRef = useRef(null);

  useEffect(() => {
    if (open) {
      const init = {};
      for (const f of fields) init[f.name] = f.default ?? (f.type === 'checkbox' ? false : '');
      setValues(init); setError(''); setBusy(false);
      setTimeout(() => firstRef.current?.focus(), 0);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const set = (name, v) => setValues((o) => ({ ...o, [name]: v }));

  const submit = async (e) => {
    e.preventDefault();
    for (const f of fields) {
      if (f.required && !String(values[f.name] ?? '').trim()) { setError(`${f.label} is required`); return; }
    }
    setBusy(true); setError('');
    try {
      // drop empty strings so they persist as NULL
      const clean = {};
      for (const f of fields) {
        let v = values[f.name];
        if (f.type === 'checkbox') v = v ? 1 : 0;
        else if (f.type === 'number') v = v === '' || v == null ? null : Number(v);
        else if (v === '') v = undefined;
        if (v !== undefined) clean[f.name] = v;
      }
      await onSubmit(clean);
    } catch (err) { setError(err.message || String(err)); setBusy(false); }
  };

  return (
    <div className="t-cmd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="t-modal" onSubmit={submit}>
        <div className="t-modal-head">
          <span>{title}</span>
          <button type="button" className="t-icon-btn" onClick={onClose} title="Close"><IconX size={16} stroke={2} /></button>
        </div>
        <div className="t-modal-body">
          {fields.map((f, i) => (
            <label className="t-modal-field" key={f.name}>
              <span>{f.label}{f.required ? ' *' : ''}</span>
              {f.type === 'select' ? (
                <select ref={i === 0 ? firstRef : undefined} value={values[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)}>
                  <option value="">—</option>
                  {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : f.type === 'checkbox' ? (
                <input type="checkbox" className="t-checkbox" checked={!!values[f.name]} onChange={(e) => set(f.name, e.target.checked)} />
              ) : (
                <input ref={i === 0 ? firstRef : undefined} type={f.type === 'number' ? 'number' : 'text'}
                  placeholder={f.placeholder || ''} value={values[f.name] ?? ''} onChange={(e) => set(f.name, e.target.value)} />
              )}
            </label>
          ))}
          {error && <div className="t-login-error">{error}</div>}
        </div>
        <div className="t-modal-foot">
          <button type="button" className="t-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="t-btn solid" disabled={busy}>{busy ? 'Creating…' : 'Create'}</button>
        </div>
      </form>
    </div>
  );
}
