import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDataProvider } from 'ra-core';
import {
  IconSearch, IconTargetArrow, IconBuildingSkyscraper, IconUsers, IconPhone,
} from '@tabler/icons-react';

// Twenty-style command menu: a centered overlay search across leads / companies / staff.
// Opened from the sidebar "Search" item or Ctrl/Cmd+K. Click (or Enter) a result to navigate.
const GROUPS = [
  { resource: 'leads', label: 'Leads', icon: IconTargetArrow, name: (r) => r.business || `Lead #${r.id}`,
    sub: (r) => [r.contact, r.city].filter(Boolean).join(' · '), to: (r) => `/leads/${r.id}/show` },
  { resource: 'companies', label: 'Companies', icon: IconBuildingSkyscraper, name: (r) => r.name || `Company #${r.id}`,
    sub: (r) => [r.industry, r.city].filter(Boolean).join(' · '), to: (r) => `/companies/${r.id}/show` },
  { resource: 'staff', label: 'Staff', icon: IconUsers, name: (r) => r.name || `Staff #${r.id}`,
    sub: (r) => [r.role, r.email].filter(Boolean).join(' · '), to: (r) => `/staff/${r.id}/show` },
  { resource: 'calls', label: 'Calls', icon: IconPhone, name: (r) => `Call #${r.id}`,
    sub: (r) => [r.caller, r.outcome].filter(Boolean).join(' · '), to: (r) => `/calls/${r.id}/show` },
];

export function SearchMenu({ open, onClose }) {
  const navigate = useNavigate();
  const dp = useDataProvider();
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]); // flat list of { group, row }
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const timer = useRef(null);

  useEffect(() => { if (open) { setQ(''); setResults([]); setActive(0); setTimeout(() => inputRef.current?.focus(), 0); } }, [open]);

  const run = useCallback(async (term) => {
    if (!term || !term.trim()) { setResults([]); return; }
    const flat = [];
    await Promise.all(GROUPS.map(async (g) => {
      try {
        const { data } = await dp.getList(g.resource, {
          pagination: { page: 1, perPage: 5 }, sort: { field: 'id', order: 'ASC' }, filter: { q: term.trim() },
        });
        for (const row of data) flat.push({ group: g, row });
      } catch { /* ignore a failing resource */ }
    }));
    setResults(flat);
    setActive(0);
  }, [dp]);

  useEffect(() => {
    if (!open) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => run(q), 180);
    return () => clearTimeout(timer.current);
  }, [q, open, run]);

  const go = (item) => { onClose(); navigate(item.group.to(item.row)); };

  const onKey = (e) => {
    if (e.key === 'Escape') { onClose(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter' && results[active]) { e.preventDefault(); go(results[active]); }
  };

  if (!open) return null;
  // group the flat results back into sections (keep flat index for active highlighting)
  let idx = -1;
  return (
    <div className="t-cmd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="t-cmd" role="dialog" aria-label="Search">
        <div className="t-cmd-input">
          <IconSearch size={16} stroke={2} />
          <input ref={inputRef} value={q} placeholder="Search leads, companies, staff, calls…"
            onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} />
        </div>
        <div className="t-cmd-results">
          {q.trim() && results.length === 0 && <div className="t-cmd-empty">No matches.</div>}
          {!q.trim() && <div className="t-cmd-empty">Type to search across the workspace.</div>}
          {GROUPS.map((g) => {
            const items = results.filter((r) => r.group === g);
            if (!items.length) return null;
            const Icon = g.icon;
            return (
              <div className="t-cmd-group" key={g.resource}>
                <div className="t-cmd-group-label">{g.label}</div>
                {items.map((item) => {
                  idx += 1; const i = idx;
                  return (
                    <button key={g.resource + '-' + item.row.id}
                      className={'t-cmd-item' + (i === active ? ' is-active' : '')}
                      onMouseEnter={() => setActive(i)} onClick={() => go(item)}>
                      <Icon size={16} stroke={2} />
                      <span className="t-cmd-name">{g.name(item.row)}</span>
                      <span className="t-cmd-sub">{g.sub(item.row)}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
        <div className="t-cmd-foot"><kbd>↑</kbd><kbd>↓</kbd> navigate · <kbd>↵</kbd> open · <kbd>esc</kbd> close</div>
      </div>
    </div>
  );
}
