import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  IconLayoutGrid, IconCalendarEvent, IconCircleDot, IconBriefcase,
  IconTargetArrow, IconBuildingSkyscraper, IconPhone, IconUsers, IconPhoneCall,
} from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { workspaceProvider as wp } from '../workspaceProvider';

const todayIso = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

// CRM landing dashboard (Twenty style), modelled on the current CRM's employee landing: a greeting,
// the setter's dial count + queue summary (sales roles), a snapshot of upcoming bookings, the
// sale-cycle pipeline and open projects — role-gated the same way the sidebar is.
export function CrmHome() {
  const navigate = useNavigate();
  const [me, setMe] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [cycle, setCycle] = useState([]);
  const [projects, setProjects] = useState([]);
  const [dial, setDial] = useState(null);     // today dial counts {dials,contacts,booked,due}

  useEffect(() => {
    let live = true;
    wp.me().then((d) => { if (live) setMe(d); }).catch(() => { if (live) setMe({ user: {}, roles: {} }); });
    wp.bookingsMine(todayIso(), '9999-12-31').then((d) => { if (live) setBookings(d.bookings || []); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const roles = me?.roles || {};
  useEffect(() => {
    let live = true;
    if (roles.sales) wp.scGet(false, 'list').then((d) => { if (live) setCycle(d.leads || []); }).catch(() => {});
    if (roles.sales) wp.crmGet('stats').then((d) => { if (live) setDial(d); }).catch(() => {});
    if (roles.projects || roles.pm) wp.projGet(false, 'list', '').then((d) => { if (live) setProjects(d.projects || d.leads || []); }).catch(() => {});
    return () => { live = false; };
  }, [roles.sales, roles.projects, roles.pm]);

  const name = me?.user?.name || me?.user?.username || '';
  const openProjects = projects.filter((p) => !(p.completed_at || p.completed));

  const tiles = [
    { show: !!roles.sales, icon: <IconPhoneCall size={18} stroke={2} />, n: dial ? dial.dials : 0, label: 'Dials today', to: '/dialer' },
    { show: !!roles.sales, icon: <IconPhone size={18} stroke={2} />, n: dial ? dial.due : 0, label: 'Leads to call', to: '/dialer' },
    { show: true, icon: <IconCalendarEvent size={18} stroke={2} />, n: bookings.length, label: 'Upcoming bookings', to: '/bookings' },
    { show: !!roles.sales, icon: <IconCircleDot size={18} stroke={2} />, n: cycle.length, label: 'In sale cycle', to: '/salecycle' },
    { show: !!(roles.projects || roles.pm), icon: <IconBriefcase size={18} stroke={2} />, n: openProjects.length, label: 'Open projects', to: '/projects' },
  ].filter((t) => t.show);

  const quick = [
    { icon: <IconTargetArrow size={16} stroke={2} />, label: 'Leads', to: '/leads' },
    { icon: <IconBuildingSkyscraper size={16} stroke={2} />, label: 'Companies', to: '/companies' },
    { icon: <IconPhone size={16} stroke={2} />, label: 'Calls', to: '/calls' },
    { icon: <IconUsers size={16} stroke={2} />, label: 'Staff', to: '/staff' },
  ];

  return (
    <>
      <div className="t-topbar">
        <div className="t-title"><IconLayoutGrid size={16} stroke={2} />Home</div>
        <div className="t-spacer" />
        <ThemeToggle /><UserMenu />
      </div>

      <div className="t-hub" style={{ maxWidth: 960, marginInline: 'auto', width: '100%', boxSizing: 'border-box' }}>
        <div className="t-crmhome-hello">
          <h2>{name ? `Welcome back, ${name.split(' ')[0]}` : 'Welcome'}</h2>
          <p className="t-settings-note" style={{ margin: 0 }}>Here's your CRM at a glance.
            {roles.sales && dial ? ` Today: ${dial.dials} dials · ${dial.contacts} contacts · ${dial.booked} booked.` : ''}</p>
        </div>

        <div className="t-stat-grid">
          {tiles.map((t) => (
            <button key={t.label} className="t-stat-tile" onClick={() => navigate(t.to)}>
              <div className="t-stat-ic">{t.icon}</div>
              <div className="t-stat-n">{t.n}</div>
              <div className="t-stat-label">{t.label}</div>
            </button>
          ))}
        </div>

        <div className="t-widget-head" style={{ marginTop: 20 }}>Upcoming bookings</div>
        <div className="t-widget-card">
          {bookings.length === 0 ? <div className="t-cell-muted">No upcoming bookings.</div> : bookings.slice(0, 6).map((b) => (
            <div key={b.id} className="t-field-row" style={{ cursor: 'pointer' }} onClick={() => navigate('/bookings')}>
              <div className="t-field-value">{b.title || '(untitled)'}<span className="t-cell-muted"> · {b.day} {b.time}</span></div>
              {b.client_business && <span className="t-cell-muted">{b.client_business}</span>}
            </div>
          ))}
        </div>

        {roles.sales && (
          <>
            <div className="t-widget-head" style={{ marginTop: 16 }}>My sale cycle</div>
            <div className="t-widget-card">
              {cycle.length === 0 ? <div className="t-cell-muted">No leads in your sale cycle.</div> : cycle.slice(0, 6).map((l) => (
                <div key={l.id} className="t-field-row" style={{ cursor: 'pointer' }} onClick={() => navigate('/salecycle')}>
                  <div className="t-field-value">{l.business || `Lead #${l.id}`}</div>
                  <span className="t-cell-muted">{(l.steps || []).length} steps</span>
                </div>
              ))}
            </div>
          </>
        )}

        {(roles.projects || roles.pm) && (
          <>
            <div className="t-widget-head" style={{ marginTop: 16 }}>Open projects</div>
            <div className="t-widget-card">
              {openProjects.length === 0 ? <div className="t-cell-muted">No open projects.</div> : openProjects.slice(0, 6).map((p) => (
                <div key={p.id} className="t-field-row" style={{ cursor: 'pointer' }} onClick={() => navigate('/projects')}>
                  <div className="t-field-value">{p.business || p.title}</div>
                  {p.pm_username && <span className="t-cell-muted">PM @{p.pm_username}</span>}
                </div>
              ))}
            </div>
          </>
        )}

        <div className="t-widget-head" style={{ marginTop: 16 }}>Jump to</div>
        <div className="t-quick-grid">
          {quick.map((q) => (
            <button key={q.label} className="t-quick-tile" onClick={() => navigate(q.to)}>
              {q.icon}<span>{q.label}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
