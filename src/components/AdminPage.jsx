import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { IconShieldLock } from '@tabler/icons-react';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';
import { workspaceProvider as wp } from '../workspaceProvider';

// The admin-section tab bar (every page is admin-only). Staff keeps its own list route.
const TABS = [
  ['Admins', '/admin/admins'],
  ['Employees', '/admin/employees'],
  ['Hiring', '/admin/hiring'],
  ['Lead import', '/admin/import'],
  ['Refill', '/admin/refill'],
  ['Categories', '/admin/categories'],
  ['Team', '/admin/team'],
  ['Activity', '/admin/activity'],
];

// Admin gate: resolves to the /account/me payload, or redirects non-admins to /crm.
export function useAdminGate() {
  const navigate = useNavigate();
  const [me, setMe] = useState(null);
  useEffect(() => {
    wp.me().then((d) => { setMe(d); if (!d.is_admin) navigate('/crm', { replace: true }); })
      .catch(() => navigate('/crm', { replace: true }));
  }, [navigate]);
  return me;
}

// Shared admin page chrome: breadcrumb header + section tab bar. `actions` renders in the header.
export function AdminHeader({ title, actions }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object"><IconShieldLock size={16} stroke={2} />Admin</span>
          <span className="t-bc-sep">{' / '}</span>
          <span className="t-bc-object">{title}</span>
        </div>
        <div className="t-record-title">{title}</div>
        <div className="t-spacer" />
        {actions}
        <ThemeToggle /><UserMenu />
      </div>
      <div className="t-viewbar">
        {TABS.map(([label, to]) => (
          <button key={to} className={'t-view-tab' + (pathname === to ? ' active' : '')} onClick={() => navigate(to)}>{label}</button>
        ))}
      </div>
    </>
  );
}

// A one-time "copy this now" banner for generated passwords (shown once, never stored/logged).
export function SecretBanner({ secret, onDismiss }) {
  if (!secret) return null;
  return (
    <div className="t-secret-banner">
      <div>
        <strong>{secret.label || 'Generated password'}</strong> for <code>{secret.username}</code> —
        copy it now, it won't be shown again: <code className="t-secret-value">{secret.password}</code>
      </div>
      <button className="t-btn" onClick={() => navigator.clipboard?.writeText(secret.password)}>Copy</button>
      <button className="t-btn" onClick={onDismiss}>Dismiss</button>
    </div>
  );
}
