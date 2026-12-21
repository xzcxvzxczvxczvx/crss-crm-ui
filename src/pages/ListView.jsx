import { useState, useRef, useEffect, useCallback } from 'react';
import { useGetList, useDataProvider } from 'ra-core';
import { useNavigate } from 'react-router-dom';
import {
  IconFilter, IconArrowsSort, IconSearch, IconDotsVertical,
  IconChevronDown, IconChevronUp, IconPlus, IconTrash, IconX,
  IconFileExport, IconColumns, IconCheck,
} from '@tabler/icons-react';
import { StatusTag } from '../components/StatusTag';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { CreateModal } from '../components/CreateModal';
import { useConfirm } from '../components/Dialogs';

const initial = (s) => ((s || '?').trim()[0] || '?').toUpperCase();
const PAGE_SIZE = 25;

// Small click-outside popover.
function Popover({ open, onClose, children, align = 'left' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open, onClose]);
  if (!open) return null;
  return <div className={'t-pop ' + align} ref={ref} onClick={(e) => e.stopPropagation()}>{children}</div>;
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

// Generic Twenty-style record index.
// columns: [{ field, label, primary?, tag?, render?, sortable?(default true),
//             filterOptions?:[...], filterText?, filterBool?, checkbox?:true }]
// createFields: field specs for the Add modal (see CreateModal). bulkStage: { field, options } for a
// bulk "Set stage" action.
export function ListView({
  resource, title, icon: TitleIcon, columns, rowTo,
  defaultSort = { field: 'id', order: 'ASC' }, addLabel, onAdd, createFields, bulkStage,
}) {
  const navigate = useNavigate();
  const dp = useDataProvider();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [sort, setSort] = useState(defaultSort);
  const [filter, setFilter] = useState({});
  const [q, setQ] = useState('');
  const [openMenu, setOpenMenu] = useState(null); // 'filter' | 'sort' | 'more' | 'bulkstage'
  const [selected, setSelected] = useState(() => new Set());
  const [cbOverride, setCbOverride] = useState({}); // id -> value for checkbox columns
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [hidden, setHidden] = useState(() => new Set()); // hidden column fields
  const [actionErr, setActionErr] = useState('');
  const [confirmNode, confirm] = useConfirm();
  const sentinelRef = useRef(null);

  const { data, total, isPending, error, refetch } = useGetList(resource, {
    pagination: { page: 1, perPage: limit }, sort, filter,
  });
  const rows = data || [];
  const hasMore = total ? limit < total : false;
  const visibleColumns = columns.filter((c) => !hidden.has(c.field));

  const toggleSort = (field) => {
    setSort((s) => s.field === field ? { field, order: s.order === 'ASC' ? 'DESC' : 'ASC' } : { field, order: 'ASC' });
    setLimit(PAGE_SIZE);
  };
  const setSortField = (field, order) => { setSort({ field, order }); setLimit(PAGE_SIZE); };
  const submitSearch = (e) => { e.preventDefault(); setFilter((f) => ({ ...f, q: q || undefined })); setLimit(PAGE_SIZE); };
  const applyFilter = (key, value) => {
    setFilter((f) => { const n = { ...f }; if (value) n[key] = value; else delete n[key]; return n; });
    setLimit(PAGE_SIZE);
  };
  const activeFilters = Object.entries(filter).filter(([k, v]) => k !== 'q' && v !== undefined && v !== '');

  const loadMore = useCallback(() => { if (!isPending && hasMore) setLimit((l) => l + PAGE_SIZE); }, [isPending, hasMore]);
  useEffect(() => {
    const el = sentinelRef.current; if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && loadMore(), { root: el.closest('.t-table-wrap'), rootMargin: '200px' });
    io.observe(el); return () => io.disconnect();
  }, [loadMore]);

  // selection
  const allVisibleSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggleAll = () => setSelected(allVisibleSelected ? new Set() : new Set(rows.map((r) => r.id)));
  const toggleOne = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const clearSel = () => setSelected(new Set());
  const deleteSelected = async () => {
    if (!selected.size) return;
    if (!(await confirm({ title: 'Delete records', message: `Delete ${selected.size} ${resource}? This cannot be undone.`, confirmLabel: 'Delete' }))) return;
    setBusy(true); setActionErr('');
    try { await dp.deleteMany(resource, { ids: [...selected] }); clearSel(); await refetch(); }
    catch (e) { setActionErr('Delete failed: ' + (e.message || e)); }
    finally { setBusy(false); }
  };
  const setStageSelected = async (value) => {
    if (!selected.size || !bulkStage) return;
    setOpenMenu(null); setBusy(true); setActionErr('');
    try { await dp.updateMany(resource, { ids: [...selected], data: { [bulkStage.field]: value } }); clearSel(); await refetch(); }
    catch (e) { setActionErr('Update failed: ' + (e.message || e)); }
    finally { setBusy(false); }
  };

  // checkbox column (e.g. leads "checked")
  const saveCheckbox = async (row, field, next) => {
    setCbOverride((o) => ({ ...o, [row.id]: next }));
    try { await dp.update(resource, { id: row.id, data: { [field]: next }, previousData: row }); }
    catch { setCbOverride((o) => ({ ...o, [row.id]: row[field] ? 1 : 0 })); }
  };

  const doAddBlank = async () => {
    setBusy(true); setActionErr('');
    try {
      const rec = onAdd ? await onAdd() : {};
      const { data: created } = await dp.create(resource, { data: rec });
      if (rowTo) navigate(rowTo(created)); else await refetch();
    } catch (e) { setActionErr('Add failed: ' + (e.message || e)); }
    finally { setBusy(false); }
  };
  const handleAddClick = () => { if (createFields) setShowCreate(true); else doAddBlank(); };
  const submitCreate = async (values) => {
    const { data: created } = await dp.create(resource, { data: values });
    setShowCreate(false);
    if (rowTo) navigate(rowTo(created)); else await refetch();
  };

  const exportCsv = () => {
    setOpenMenu(null);
    const header = visibleColumns.map((c) => c.label);
    const lines = [header.map(csvCell).join(',')];
    for (const r of rows) lines.push(visibleColumns.map((c) => csvCell(r[c.field])).join(','));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${resource}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const toggleColumn = (field) =>
    setHidden((h) => { const n = new Set(h); n.has(field) ? n.delete(field) : n.add(field); return n; });

  const filterable = columns.filter((c) => c.filterOptions || c.filterText || c.filterBool);

  return (
    <>
      <div className="t-topbar">
        <div className="t-title"><TitleIcon size={16} stroke={2} />{title}</div>
        <div className="t-spacer" />
        <ThemeToggle />
        {addLabel && (
          <button className="t-btn solid" onClick={handleAddClick} disabled={busy}>
            <IconPlus size={14} stroke={2.5} />{addLabel}
          </button>
        )}
        <UserMenu />
      </div>
      <div className="t-viewbar">
        <div className="t-view-tab active"><TitleIcon size={14} stroke={2} />All {title}</div>

        {filterable.length > 0 && (
          <div className="t-pop-anchor">
            <button className={'t-chip-btn' + (activeFilters.length ? ' is-on' : '')}
              onClick={() => setOpenMenu((m) => (m === 'filter' ? null : 'filter'))}>
              <IconFilter size={14} stroke={2} />Filter{activeFilters.length ? ` · ${activeFilters.length}` : ''}
            </button>
            <Popover open={openMenu === 'filter'} onClose={() => setOpenMenu(null)}>
              {filterable.map((c) => (
                <div className="t-pop-group" key={c.field}>
                  <div className="t-pop-label">{c.label}</div>
                  {c.filterOptions ? (
                    <select className="t-edit-input" value={filter[c.field] || ''}
                      onChange={(e) => applyFilter(c.field, e.target.value)}>
                      <option value="">Any</option>
                      {c.filterOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : c.filterBool ? (
                    <select className="t-edit-input" value={filter[c.field] ?? ''}
                      onChange={(e) => applyFilter(c.field, e.target.value)}>
                      <option value="">Any</option>
                      <option value="1">Yes</option>
                      <option value="0">No</option>
                    </select>
                  ) : (
                    <input className="t-edit-input" placeholder={`Filter ${c.label.toLowerCase()}…`}
                      value={filter[c.field + '_like'] || ''}
                      onChange={(e) => applyFilter(c.field + '_like', e.target.value)} />
                  )}
                </div>
              ))}
              {activeFilters.length > 0 && (
                <button className="t-pop-item" onClick={() => { setFilter((f) => (f.q ? { q: f.q } : {})); }}>
                  <IconX size={13} stroke={2} />Clear filters
                </button>
              )}
            </Popover>
          </div>
        )}

        <div className="t-pop-anchor">
          <button className="t-chip-btn" onClick={() => setOpenMenu((m) => (m === 'sort' ? null : 'sort'))}>
            <IconArrowsSort size={14} stroke={2} />Sort
          </button>
          <Popover open={openMenu === 'sort'} onClose={() => setOpenMenu(null)}>
            <div className="t-pop-label">Sort by</div>
            {columns.filter((c) => c.sortable !== false).map((c) => (
              <button key={c.field} className={'t-pop-item' + (sort.field === c.field ? ' is-on' : '')}
                onClick={() => { setSortField(c.field, sort.field === c.field && sort.order === 'ASC' ? 'DESC' : 'ASC'); setOpenMenu(null); }}>
                {c.label}
                {sort.field === c.field && (sort.order === 'ASC'
                  ? <IconChevronUp size={13} stroke={2} /> : <IconChevronDown size={13} stroke={2} />)}
              </button>
            ))}
          </Popover>
        </div>

        <div className="t-pop-anchor">
          <button className="t-chip-btn" title="More options" onClick={() => setOpenMenu((m) => (m === 'more' ? null : 'more'))}>
            <IconDotsVertical size={14} stroke={2} />
          </button>
          <Popover open={openMenu === 'more'} onClose={() => setOpenMenu(null)}>
            <button className="t-pop-item" onClick={exportCsv}>
              <span className="t-pop-item-l"><IconFileExport size={14} stroke={2} />Export CSV</span>
            </button>
            <div className="t-pop-label" style={{ marginTop: 4 }}><IconColumns size={13} stroke={2} style={{ verticalAlign: 'middle', marginRight: 4 }} />Columns</div>
            {columns.map((c) => (
              <button key={c.field} className="t-pop-item" onClick={() => toggleColumn(c.field)}>
                <span className="t-pop-item-l">{c.label}</span>
                {!hidden.has(c.field) && <IconCheck size={13} stroke={2} />}
              </button>
            ))}
          </Popover>
        </div>

        <div className="t-spacer" />
        <form className="t-search" onSubmit={submitSearch}>
          <IconSearch size={14} stroke={2} />
          <input placeholder="Search" value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => setFilter((f) => ({ ...f, q: q || undefined }))} />
        </form>
      </div>

      {selected.size > 0 && (
        <div className="t-bulkbar">
          <span className="t-bulk-count">{selected.size} selected</span>
          {bulkStage && (
            <div className="t-pop-anchor">
              <button className="t-btn" onClick={() => setOpenMenu((m) => (m === 'bulkstage' ? null : 'bulkstage'))} disabled={busy}>
                <IconChevronDown size={14} stroke={2} />Set stage
              </button>
              <Popover open={openMenu === 'bulkstage'} onClose={() => setOpenMenu(null)}>
                <div className="t-pop-label">Set {bulkStage.field} to</div>
                {bulkStage.options.map((o) => (
                  <button key={o} className="t-pop-item" onClick={() => setStageSelected(o)}>
                    <span className="t-pop-item-l">{o}</span>
                  </button>
                ))}
              </Popover>
            </div>
          )}
          <button className="t-btn" onClick={deleteSelected} disabled={busy}>
            <IconTrash size={14} stroke={2} />Delete
          </button>
          <button className="t-chip-btn" onClick={clearSel}><IconX size={14} stroke={2} />Clear</button>
        </div>
      )}

      {actionErr && <div className="t-login-error" style={{ margin: 12 }}>{actionErr}</div>}

      {error ? (
        <div className="t-empty">Error loading {resource}: {String(error.message || error)}</div>
      ) : (
        <div className="t-table-wrap">
          <table className="t-table">
            <thead>
              <tr>
                <th className="checkbox-col">
                  <input type="checkbox" className="t-checkbox" title="Select all"
                    checked={allVisibleSelected} onChange={toggleAll} />
                </th>
                {visibleColumns.map((c) => (
                  <th key={c.field} className={c.sortable === false ? '' : 'sortable'}
                    onClick={() => c.sortable !== false && toggleSort(c.field)}>
                    <span className="th-inner">
                      {c.label}
                      {sort.field === c.field && (sort.order === 'ASC'
                        ? <IconChevronUp size={12} stroke={2} /> : <IconChevronDown size={12} stroke={2} />)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isPending && !data ? (
                <tr><td colSpan={visibleColumns.length + 1} className="t-loading">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={visibleColumns.length + 1} className="t-empty">No {resource} found.</td></tr>
              ) : rows.map((row) => (
                <tr key={row.id} className={selected.has(row.id) ? 'is-selected' : ''}
                  onClick={() => rowTo && navigate(rowTo(row))}>
                  <td className="checkbox-col" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" className="t-checkbox"
                      checked={selected.has(row.id)} onChange={() => toggleOne(row.id)} />
                  </td>
                  {visibleColumns.map((c) => (
                    <td key={c.field} onClick={c.checkbox ? (e) => e.stopPropagation() : undefined}>
                      {c.checkbox ? (
                        <input type="checkbox" className="t-checkbox" title={c.label}
                          checked={!!(cbOverride[row.id] ?? row[c.field])}
                          onChange={(e) => saveCheckbox(row, c.field, e.target.checked ? 1 : 0)} />
                      ) : c.render ? c.render(row) : c.tag ? (
                        <StatusTag value={row[c.field]} />
                      ) : c.primary ? (
                        <span className="t-cell-primary">
                          <span className="t-avatar">{initial(row[c.field])}</span>
                          {row[c.field] || '—'}
                        </span>
                      ) : (
                        <span className={row[c.field] ? '' : 't-cell-muted'}>{row[c.field] ?? '—'}</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {hasMore && <div ref={sentinelRef} className="t-scroll-sentinel" />}
          {hasMore && <div className="t-loading-more">Loading more…</div>}
        </div>
      )}

      {createFields && (
        <CreateModal title={addLabel || `Add ${resource}`} fields={createFields}
          open={showCreate} onClose={() => setShowCreate(false)} onSubmit={submitCreate} />
      )}
      {confirmNode}
    </>
  );
}
