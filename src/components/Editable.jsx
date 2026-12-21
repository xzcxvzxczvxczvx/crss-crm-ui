import { useState, useRef, useEffect } from 'react';
import { IconPencil, IconCheck, IconX } from '@tabler/icons-react';

// Twenty-style inline edit: a display cell that turns into an input on click; Enter / blur
// commits, Escape cancels. onSave(value) returns a promise; errors revert the value.

export function EditableText({ value, onSave, type = 'text', placeholder = 'Empty', mono, href }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value ?? '');
  const ref = useRef(null);
  useEffect(() => setV(value ?? ''), [value]);
  useEffect(() => { if (editing && ref.current) { ref.current.focus(); ref.current.select?.(); } }, [editing]);

  const commit = async () => {
    setEditing(false);
    if ((v ?? '') !== (value ?? '')) {
      try { await onSave(v === '' ? null : v); } catch { setV(value ?? ''); }
    }
  };
  if (editing) {
    return (
      <input
        ref={ref} className={'t-edit-input' + (mono ? ' mono' : '')} type={type} value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setV(value ?? ''); setEditing(false); } }}
      />
    );
  }
  const url = href && value ? href(value) : null;
  if (url) {
    return (
      <span className="t-editable">
        <a href={url} target={url.startsWith('http') ? '_blank' : undefined} rel="noreferrer"
          onClick={(e) => e.stopPropagation()}>{value}</a>
        <IconPencil size={13} stroke={1.8} className="t-edit-hint t-edit-click" onClick={() => setEditing(true)} />
      </span>
    );
  }
  return (
    <span className={'t-editable' + (value ? '' : ' empty')} onClick={() => setEditing(true)}>
      {value || placeholder}
      <IconPencil size={13} stroke={1.8} className="t-edit-hint" />
    </span>
  );
}

export function EditableTextarea({ value, onSave, placeholder = 'Empty' }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value ?? '');
  const ref = useRef(null);
  useEffect(() => setV(value ?? ''), [value]);
  useEffect(() => { if (editing && ref.current) ref.current.focus(); }, [editing]);
  const commit = async () => {
    setEditing(false);
    if ((v ?? '') !== (value ?? '')) { try { await onSave(v === '' ? null : v); } catch { setV(value ?? ''); } }
  };
  if (editing) {
    return (
      <textarea
        ref={ref} className="t-edit-textarea" value={v} rows={4}
        onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Escape') { setV(value ?? ''); setEditing(false); } }}
      />
    );
  }
  return (
    <span className={'t-editable wrap' + (value ? '' : ' empty')} onClick={() => setEditing(true)}
      style={{ whiteSpace: 'pre-wrap' }}>
      {value || placeholder}
      <IconPencil size={13} stroke={1.8} className="t-edit-hint" />
    </span>
  );
}

export function EditableSelect({ value, options, onSave, render }) {
  const [editing, setEditing] = useState(false);
  const ref = useRef(null);
  useEffect(() => { if (editing && ref.current) ref.current.focus(); }, [editing]);
  if (editing) {
    return (
      <select
        ref={ref} className="t-edit-input" defaultValue={value ?? ''}
        onBlur={() => setEditing(false)}
        onChange={async (e) => {
          const nv = e.target.value || null;
          setEditing(false);
          if (nv !== value) { try { await onSave(nv); } catch {} }
        }}
      >
        <option value="">—</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  return (
    <span className="t-editable" onClick={() => setEditing(true)}>
      {render ? render(value) : (value || <span className="t-field-value empty">—</span>)}
      <IconPencil size={13} stroke={1.8} className="t-edit-hint" />
    </span>
  );
}

export function EditableCheckbox({ value, onSave, label }) {
  return (
    <label className="t-checkoff">
      <input type="checkbox" className="t-checkbox" checked={!!value}
        onChange={async (e) => { try { await onSave(e.target.checked ? 1 : 0); } catch {} }} />
      {label && <span>{label}</span>}
    </label>
  );
}

// Tags: comma-separated string <-> chips; add via input, remove via x.
export function EditableTags({ value, onSave }) {
  const tags = (value || '').split(',').map((t) => t.trim()).filter(Boolean);
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState('');
  const ref = useRef(null);
  useEffect(() => { if (adding && ref.current) ref.current.focus(); }, [adding]);
  const persist = (arr) => onSave(arr.join(', ') || null).catch(() => {});
  const add = () => {
    const t = v.trim();
    setAdding(false); setV('');
    if (t && !tags.includes(t)) persist([...tags, t]);
  };
  return (
    <span className="t-tags">
      {tags.map((t) => (
        <span key={t} className="t-tag gray t-tag-rm">
          {t}
          <IconX size={11} stroke={2} onClick={() => persist(tags.filter((x) => x !== t))} />
        </span>
      ))}
      {adding ? (
        <input ref={ref} className="t-edit-input tag" value={v}
          onChange={(e) => setV(e.target.value)} onBlur={add}
          onKeyDown={(e) => { if (e.key === 'Enter') add(); if (e.key === 'Escape') { setV(''); setAdding(false); } }} />
      ) : (
        <span className="t-tag-add" onClick={() => setAdding(true)}>+ Add</span>
      )}
    </span>
  );
}
