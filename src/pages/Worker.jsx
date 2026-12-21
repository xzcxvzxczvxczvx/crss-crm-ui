import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useGetIdentity } from 'ra-core';
import { IconUser, IconChevronLeft } from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { workspaceProvider as wp } from '../workspaceProvider';

const p2 = (n) => String(n).padStart(2, '0');
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const nowHm = () => { const d = new Date(); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const TONE = (o) => ['booked', 'interested', 'closed'].includes(o) ? 'green'
  : o === 'callback' ? 'orange' : ['not interested', 'dnc'].includes(o) ? 'red' : 'gray';
const WINDOWS = [['today', 'Today'], ['week', 'This week'], ['last30', 'Last 30 days'], ['all', 'All time']];

function Tile({ v, label }) {
  return <div className="t-stat-tile" style={{ cursor: 'default' }}><div className="t-stat-n">{v}</div><div className="t-stat-label">{label}</div></div>;
}

export function Worker() {
  const { username } = useParams();
  const navigate = useNavigate();
  const { data: identity } = useGetIdentity();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [win, setWin] = useState('last30');

  const load = useCallback(() => {
    setErr('');
    wp.worker(username, todayIso(), nowHm()).then(setData).catch((e) => setErr(e.message || String(e)));
  }, [username]);
  useEffect(() => { load(); }, [load]);

  if (identity && !identity.is_admin) return <div className="t-login-error" style={{ margin: 16 }}>Admins only.</div>;
  if (err) return (
    <>
      <div className="t-record-header"><button className="t-icon-btn" onClick={() => navigate('/staff')}><IconChevronLeft size={18} /></button>
        <div className="t-record-title">Worker</div><div className="t-spacer" /><ThemeToggle /><UserMenu /></div>
      <div className="t-login-error" style={{ margin: 16 }}>{err}</div>
    </>
  );
  if (!data) return <div className="t-loading">Loading…</div>;

  const c = data.crm[win] || {};
  const roles = [
    data.employee.is_admin && 'admin', data.employee.does_assigned && 'assigned', data.employee.does_prospecting && 'prospecting',
    data.employee.does_inbound && 'inbound', data.employee.does_project_work && 'project work', data.employee.is_project_manager && 'PM',
  ].filter(Boolean);
  const maxDial = Math.max(1, ...data.crm.daily.map((d) => d.dials));
  const days14 = [];
  for (let i = 13; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days14.push(`${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`); }
  const byDay = Object.fromEntries(data.crm.daily.map((d) => [d.day, d]));
  const outTotal = data.crm.outcomes.reduce((s, o) => s + o.n, 0) || 1;
  const s = data.calendar;

  return (
    <>
      <div className="t-record-header">
        <button className="t-icon-btn" onClick={() => navigate('/staff')} title="Back to staff"><IconChevronLeft size={18} /></button>
        <div className="t-breadcrumb"><span className="t-bc-object"><IconUser size={16} stroke={2} />Worker</span><span className="t-bc-sep">{' / '}</span></div>
        <div className="t-record-title">{data.employee.name} <span className="t-cell-muted">@{data.employee.username}</span></div>
        <div className="t-spacer" /><ThemeToggle /><UserMenu />
      </div>

      <div className="t-hub" style={{ maxWidth: 1100, marginInline: 'auto', width: '100%', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {roles.map((r) => <span key={r} className="t-tag gray">{r}</span>)}
          {!data.employee.active && <span className="t-tag red">archived</span>}
        </div>

        <div className="t-widget-head">CRM activity</div>
        <div className="t-viewbar" style={{ gap: 2 }}>
          {WINDOWS.map(([k, label]) => <button key={k} className={'t-view-tab' + (win === k ? ' active' : '')} onClick={() => setWin(k)}>{label}</button>)}
        </div>
        <div className="t-stat-grid">
          <Tile v={c.dials ?? 0} label="dials" />
          <Tile v={c.contacts ?? 0} label="contacts" />
          <Tile v={`${c.contact_rate ?? 0}%`} label="contact rate" />
          <Tile v={c.booked ?? 0} label="booked" />
          <Tile v={c.closed ?? 0} label="closed" />
          <Tile v={c.leads ?? 0} label="leads touched" />
        </div>

        <div className="t-widget-head" style={{ marginTop: 16 }}>Calls per day (last 14 days)</div>
        <div className="t-widget-card">
          <div className="t-worker-bars">
            {days14.map((day) => {
              const d = byDay[day] || { dials: 0, contacts: 0 };
              const h = Math.round((d.dials / maxDial) * 110);
              const ch = d.dials ? Math.round((d.contacts / d.dials) * h) : 0;
              const [, m, dd] = day.split('-').map(Number);
              return (
                <div key={day} className="t-worker-bar" title={`${day}: ${d.dials} dials, ${d.contacts} contacts`}>
                  <em>{d.dials || ''}</em>
                  <div className="t-worker-stack" style={{ height: h }}><div className="c" style={{ height: ch }} /><div className="d" style={{ height: h - ch }} /></div>
                  <i>{m}/{dd}</i>
                </div>
              );
            })}
          </div>
          <div className="t-worker-legend"><span className="d">dials</span><span className="c">contacts</span></div>
        </div>

        <div className="t-widget-head" style={{ marginTop: 16 }}>Call outcomes (last 30 days)</div>
        <div className="t-widget-card">
          {data.crm.outcomes.length === 0 ? <div className="t-cell-muted">No calls in the last 30 days.</div> : data.crm.outcomes.map((o) => (
            <div key={o.outcome} className="t-worker-out">
              <span>{o.outcome}</span>
              <div className="t-worker-track"><div className={'t-worker-fill ' + TONE(o.outcome)} style={{ width: `${(o.n / outTotal * 100).toFixed(1)}%` }} /></div>
              <span className="t-cell-muted" style={{ textAlign: 'right' }}>{o.n}</span>
            </div>
          ))}
        </div>

        <div className="t-widget-head" style={{ marginTop: 16 }}>Recent calls</div>
        <div className="t-widget-card">
          {data.crm.recent.length === 0 ? <div className="t-cell-muted">No calls logged.</div> : data.crm.recent.map((r, i) => (
            <div key={i} className="t-field-row">
              <div className="t-field-value">{r.business || '—'}{r.note ? <span className="t-cell-muted"> · {r.note}</span> : null}</div>
              <span className={'t-tag ' + TONE(r.outcome)}>{r.outcome}</span>
            </div>
          ))}
        </div>

        <div className="t-widget-head" style={{ marginTop: 16 }}>Calendar</div>
        <div className="t-stat-grid">
          <Tile v={s.total} label="total bookings" />
          <Tile v={s.upcoming} label="upcoming" />
          <Tile v={s.past} label="already happened" />
          <Tile v={s.this_week} label="this week" />
          <Tile v={s.this_month} label="this month" />
          <Tile v={s.hours_booked} label="hours booked" />
          <Tile v={`${s.avg_length} min`} label="average length" />
        </div>

        <div className="t-widget-head" style={{ marginTop: 16 }}>Coming up</div>
        <div className="t-widget-card">
          {s.next.length === 0 ? <div className="t-cell-muted">Nothing coming up.</div> : s.next.map((b) => (
            <div key={b.id} className="t-field-row">
              <div className="t-field-value">{b.title || '(untitled)'}<span className="t-cell-muted"> · {b.day} {b.time}</span></div>
              <span className="t-cell-muted">{b.duration_min} min</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
