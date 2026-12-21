import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGetList } from 'ra-core';
import { IconShieldLock, IconUsers, IconBuildingSkyscraper, IconTargetArrow } from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { workspaceProvider as wp } from '../workspaceProvider';

// Admin-only area (mirrors the hub's role-gated admin tile). Shows team + workspace counts and a
// jump into the Staff manager. Non-admins are redirected to the hub.
function Widget({ title, icon: Icon, children }) {
  return (
    <div className="t-widget-card">
      <div className="t-widget-head">{Icon && <Icon size={16} stroke={2} style={{ marginRight: 6 }} />}{title}</div>
      <div className="t-widget-body">{children}</div>
    </div>
  );
}

export function WorkspaceAdmin() {
  const navigate = useNavigate();
  const [me, setMe] = useState(null);
  const leads = useGetList('leads', { pagination: { page: 1, perPage: 1 }, sort: { field: 'id', order: 'ASC' } });
  const companies = useGetList('companies', { pagination: { page: 1, perPage: 1 }, sort: { field: 'id', order: 'ASC' } });
  const staff = useGetList('staff', { pagination: { page: 1, perPage: 1 }, sort: { field: 'id', order: 'ASC' } });

  useEffect(() => {
    wp.me().then((d) => { setMe(d); if (!d.is_admin) navigate('/workspace', { replace: true }); })
      .catch(() => navigate('/workspace', { replace: true }));
  }, [navigate]);

  if (!me) return <div className="t-loading">Loading…</div>;
  if (!me.is_admin) return <div className="t-empty">Admins only.</div>;

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object" onClick={() => navigate('/workspace')}><IconShieldLock size={16} stroke={2} />Workspace</span>
          <span className="t-bc-sep">{' / '}</span>
          <span className="t-bc-object">Admin</span>
        </div>
        <div className="t-record-title">Admin</div>
        <div className="t-spacer" />
        <ThemeToggle /><UserMenu />
      </div>

      <div className="t-widget-grid">
        <Widget title="Team" icon={IconUsers}>
          <div className="t-field-row"><div className="t-field-label"><IconUsers size={16} stroke={1.6} /><span>Staff</span></div>
            <div className="t-field-value">{staff.total ?? '—'} members</div></div>
          <div className="t-settings-actions"><button className="t-btn" onClick={() => navigate('/staff')}>Manage staff</button></div>
        </Widget>
        <Widget title="Pipeline" icon={IconTargetArrow}>
          <div className="t-field-row"><div className="t-field-label"><IconTargetArrow size={16} stroke={1.6} /><span>Leads</span></div>
            <div className="t-field-value">{leads.total ?? '—'}</div></div>
          <div className="t-field-row"><div className="t-field-label"><IconBuildingSkyscraper size={16} stroke={1.6} /><span>Companies</span></div>
            <div className="t-field-value">{companies.total ?? '—'}</div></div>
          <div className="t-settings-actions"><button className="t-btn" onClick={() => navigate('/leads')}>Open CRM</button></div>
        </Widget>
      </div>
    </>
  );
}
