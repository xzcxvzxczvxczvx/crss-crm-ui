import { useState, useRef, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useLogout } from 'ra-core';
import {
  IconTargetArrow, IconUsers, IconBuildingSkyscraper, IconPhone,
  IconSettings, IconSearch, IconChevronDown, IconLayoutGrid, IconDatabase, IconLogout,
  IconCalendarEvent, IconCircleDot, IconFile, IconBriefcase, IconArrowUpRight,
  IconPhoneCall, IconBook2, IconShieldLock, IconUserShield, IconUserPlus,
  IconUpload, IconRefresh, IconTags, IconHistory,
} from '@tabler/icons-react';
import { useSearch } from './Layout';
import { workspaceProvider as wp } from '../workspaceProvider';

function Item({ to, icon: Icon, children, end }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => 't-nav-item' + (isActive ? ' active' : '')}>
      <Icon size={16} stroke={2} />
      <span>{children}</span>
    </NavLink>
  );
}

// Workspace switcher (Twenty MultiWorkspace dropdown): switch between the Workspace hub and the CRM,
// and sign out.
function WorkspaceDropdown() {
  const navigate = useNavigate();
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const go = (to) => { setOpen(false); navigate(to); };
  return (
    <div className="t-ws-anchor" ref={ref}>
      <button className="t-ws" title="CRSS workspace" onClick={() => setOpen((o) => !o)}>
        <div className="t-ws-logo">C</div>
        <div className="t-ws-name">CRSS</div>
        <IconChevronDown size={14} stroke={2} className="t-ws-chev" />
      </button>
      {open && (
        <div className="t-ws-pop">
          <div className="t-pop-label">CRSS workspace</div>
          <button className="t-pop-item" onClick={() => { setOpen(false); window.open('/workspace', 'crss-workspace'); }}>
            <span className="t-pop-item-l"><IconLayoutGrid size={15} stroke={2} />Workspace hub</span>
          </button>
          <button className="t-pop-item" onClick={() => go('/crm')}>
            <span className="t-pop-item-l"><IconDatabase size={15} stroke={2} />CRM home</span>
          </button>
          <div className="t-ws-sep" />
          <button className="t-pop-item" onClick={() => { setOpen(false); logout(); }}>
            <span className="t-pop-item-l"><IconLogout size={15} stroke={2} />Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function Sidebar() {
  const { open: openSearch } = useSearch();
  const [roles, setRoles] = useState(null);
  useEffect(() => { wp.me().then((d) => setRoles(d.roles || {})).catch(() => setRoles({})); }, []);
  const r = roles || {};
  return (
    <aside className="t-sidebar">
      {/* AppHeader row (48px, border-bottom medium) with the workspace switcher. */}
      <div className="t-ws-header">
        <WorkspaceDropdown />
      </div>

      <div className="t-nav-content">
        <div className="t-nav-section">
          <button className="t-nav-item t-nav-btn" onClick={openSearch} title="Search (Ctrl/Cmd+K)">
            <IconSearch size={16} stroke={2} /><span>Search</span>
            <span className="t-nav-kbd">⌘K</span>
          </button>
        </div>

        <div className="t-nav-section">
          <div className="t-nav-label t-nav-label-row">
            <span>Workspace</span>
            <button className="t-nav-hub-btn" title="Open the workspace hub"
              onClick={() => window.open('/workspace', 'crss-workspace')}>
              <IconArrowUpRight size={12} stroke={2} />Hub
            </button>
          </div>
          <Item end to="/crm" icon={IconLayoutGrid}>Home</Item>
          <Item to="/leads" icon={IconTargetArrow}>Leads</Item>
          <Item to="/companies" icon={IconBuildingSkyscraper}>Companies</Item>
          <Item to="/calls" icon={IconPhone}>Calls</Item>
          <Item to="/staff" icon={IconUsers}>Staff</Item>
          <Item to="/crm/settings" icon={IconSettings}>Settings</Item>
        </div>

        <div className="t-nav-section">
          <div className="t-nav-label">Sales</div>
          {r.sales && <Item to="/dialer" icon={IconPhoneCall}>Dialer</Item>}
          {r.sales && <Item to="/scripts" icon={IconBook2}>Scripts</Item>}
          <Item to="/bookings" icon={IconCalendarEvent}>Bookings</Item>
          {r.sales && <Item to="/salecycle" icon={IconCircleDot}>Sale cycle</Item>}
          {(r.projects || r.pm) && <Item to="/projects" icon={IconBriefcase}>Projects</Item>}
          {r.admin && <Item to="/contracts" icon={IconFile}>Contracts</Item>}
        </div>

        {r.admin && (
          <div className="t-nav-section">
            <div className="t-nav-label">Admin</div>
            <Item to="/admin/admins" icon={IconUserShield}>Admins</Item>
            <Item to="/admin/employees" icon={IconUsers}>Employees</Item>
            <Item to="/admin/hiring" icon={IconUserPlus}>Hiring</Item>
            <Item to="/admin/import" icon={IconUpload}>Lead import</Item>
            <Item to="/admin/refill" icon={IconRefresh}>Lead refill</Item>
            <Item to="/admin/categories" icon={IconTags}>Categories</Item>
            <Item to="/admin/team" icon={IconShieldLock}>Team</Item>
            <Item to="/admin/activity" icon={IconHistory}>Activity log</Item>
          </div>
        )}
      </div>
    </aside>
  );
}
