import { IconUsers, IconChartBar } from '@tabler/icons-react';
import { Link } from 'react-router-dom';
import { ListView } from './ListView';
import { StatusTag } from '../components/StatusTag';

const ROLES = ['Owner', 'Executive', 'Manager', 'Setter', 'Closer'];

const COLUMNS = [
  { field: 'name', label: 'Name', primary: true },
  { field: 'username', label: 'Username' },
  { field: 'role', label: 'Role', filterOptions: ROLES },
  { field: 'email', label: 'Email', filterText: true },
  { field: 'phone', label: 'Phone' },
  { field: 'is_executive', label: 'Executive', filterBool: true, render: (r) => r.is_executive ? <StatusTag value="yes" /> : <span className="t-cell-muted">no</span> },
  { field: 'active', label: 'Active', filterBool: true, render: (r) => r.active ? <StatusTag value="active" /> : <StatusTag value="inactive" /> },
  // Admin: jump to this worker's dial/calendar stats profile (the worker page). Non-admins get a
  // 403 on that page; the link is harmless for them. Only shown when the staff row has a username.
  { field: '_stats', label: 'Stats', sortable: false, render: (r) => r.username
    ? <Link to={`/workers/${encodeURIComponent(r.username)}`} className="t-btn" onClick={(e) => e.stopPropagation()}><IconChartBar size={13} stroke={2} />View</Link>
    : <span className="t-cell-muted">—</span> },
];

const CREATE_FIELDS = [
  { name: 'name', label: 'Name', required: true },
  { name: 'username', label: 'Username' },
  { name: 'email', label: 'Email' },
  { name: 'phone', label: 'Phone' },
  { name: 'role', label: 'Role', type: 'select', options: ROLES, default: 'Setter' },
  { name: 'is_executive', label: 'Executive', type: 'checkbox' },
  { name: 'active', label: 'Active', type: 'checkbox', default: true },
];

export function StaffList() {
  return (
    <ListView resource="staff" title="Staff" icon={IconUsers}
      columns={COLUMNS} rowTo={(r) => `/staff/${r.id}/show`} defaultSort={{ field: 'name', order: 'ASC' }}
      addLabel="Add staff" createFields={CREATE_FIELDS} />
  );
}
