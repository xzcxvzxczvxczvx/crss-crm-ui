import { useState, useRef, useEffect, useCallback } from 'react';
import { IconX } from '@tabler/icons-react';

// Twenty-style in-page dialogs that replace the browser's window.prompt / confirm / alert.
// Each hook returns [node, ask]: render `node` somewhere in the page, call `ask(opts)` to get a
// promise that resolves with the result (or null/false on cancel).

// ---- Confirm (destructive actions) ----
export function useConfirm() {
  const [state, setState] = useState(null); // { opts, resolve }
  const confirm = useCallback((opts = {}) => new Promise((resolve) => setState({ opts, resolve })), []);
  const close = (val) => { if (state) state.resolve(val); setState(null); };
  const node = state ? (
    <ConfirmModal {...state.opts} onConfirm={() => close(true)} onCancel={() => close(false)} />
  ) : null;
  return [node, confirm];
}

function ConfirmModal({ title = 'Are you sure?', message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = true, onConfirm, onCancel }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onCancel]);
  return (
    <div className="t-cmd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="t-modal t-confirm" onMouseDown={(e) => e.stopPropagation()}>
        <div className="t-modal-head"><span>{title}</span>
          <button type="button" className="t-icon-btn" onClick={onCancel} title="Close"><IconX size={16} stroke={2} /></button></div>
        {message && <div className="t-modal-body"><p className="t-confirm-msg">{message}</p></div>}
        <div className="t-modal-foot">
          <button type="button" className="t-btn" onClick={onCancel}>{cancelLabel}</button>
          <button ref={ref} type="button" className={'t-btn ' + (danger ? 'danger' : 'solid')} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

// ---- Prompt (rename / notes) ----
// Resolves to the entered string, or null if cancelled. allowEmpty lets an empty string be submitted
// (used for notes, which can be cleared).
export function usePrompt() {
  const [state, setState] = useState(null);
  const prompt = useCallback((opts = {}) => new Promise((resolve) => setState({ opts, resolve })), []);
  const close = (val) => { if (state) state.resolve(val); setState(null); };
  const node = state ? (
    <PromptModal {...state.opts} onSubmit={(v) => close(v)} onCancel={() => close(null)} />
  ) : null;
  return [node, prompt];
}

function PromptModal({ title = 'Edit', label, initial = '', placeholder = '', multiline = false, submitLabel = 'Save', allowEmpty = false, onSubmit, onCancel }) {
  const [v, setV] = useState(initial ?? '');
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select?.(); }, []);
  const canSubmit = allowEmpty || v.trim().length > 0;
  const submit = (e) => { e?.preventDefault?.(); if (!canSubmit) return; onSubmit(v); };
  return (
    <div className="t-cmd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <form className="t-modal" onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="t-modal-head"><span>{title}</span>
          <button type="button" className="t-icon-btn" onClick={onCancel} title="Close"><IconX size={16} stroke={2} /></button></div>
        <div className="t-modal-body">
          <label className="t-modal-field">
            {label && <span>{label}</span>}
            {multiline ? (
              <textarea ref={ref} className="t-edit-textarea" rows={4} value={v} placeholder={placeholder}
                onChange={(e) => setV(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e); }} />
            ) : (
              <input ref={ref} type="text" value={v} placeholder={placeholder}
                onChange={(e) => setV(e.target.value)} />
            )}
          </label>
        </div>
        <div className="t-modal-foot">
          <button type="button" className="t-btn" onClick={onCancel}>Cancel</button>
          <button type="submit" className="t-btn solid" disabled={!canSubmit}>{submitLabel}</button>
        </div>
      </form>
    </div>
  );
}

// ---- Choose (pick a target from a menu, e.g. move into folder) ----
// options: [{ value, label, hint? }]. Resolves to the chosen value, or undefined if cancelled.
export function useChoose() {
  const [state, setState] = useState(null);
  const choose = useCallback((opts = {}) => new Promise((resolve) => setState({ opts, resolve })), []);
  const close = (val) => { if (state) state.resolve(val); setState(null); };
  const node = state ? (
    <ChooseModal {...state.opts} onPick={(v) => close(v)} onCancel={() => close(undefined)} />
  ) : null;
  return [node, choose];
}

function ChooseModal({ title = 'Choose', options = [], onPick, onCancel }) {
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onCancel]);
  return (
    <div className="t-cmd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="t-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="t-modal-head"><span>{title}</span>
          <button type="button" className="t-icon-btn" onClick={onCancel} title="Close"><IconX size={16} stroke={2} /></button></div>
        <div className="t-modal-body">
          {options.length === 0 ? <div className="t-empty">Nothing to choose from.</div> : options.map((o) => (
            <button key={String(o.value)} type="button" className="t-pop-item" onClick={() => onPick(o.value)}>
              <span className="t-pop-item-l">{o.label}</span>
              {o.hint && <span className="t-cell-muted">{o.hint}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
