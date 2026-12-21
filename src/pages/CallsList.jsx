import { IconPhone } from '@tabler/icons-react';
import { ListView } from './ListView';
import { StatusTag } from '../components/StatusTag';

const fmt = (at) => {
  if (!at) return '—';
  const d = new Date(at.replace(' ', 'T') + (String(at).includes('Z') ? '' : 'Z'));
  return isNaN(d) ? at : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

const COLUMNS = [
  { field: 'id', label: 'Call', primary: true, render: (r) => (
      <span className="t-cell-primary"><span className="t-avatar">#</span>Call #{r.id}</span>) },
  { field: 'lead_id', label: 'Lead', render: (r) => <span>#{r.lead_id}</span> },
  { field: 'caller', label: 'Caller' },
  { field: 'outcome', label: 'Outcome', tag: true, filterOptions: ['connected', 'voicemail', 'no answer', 'booked', 'not interested'] },
  { field: 'note', label: 'Note' },
  { field: 'at', label: 'When', render: (r) => <span>{fmt(r.at)}</span> },
];

export function CallsList() {
  return (
    <ListView resource="calls" title="Calls" icon={IconPhone}
      columns={COLUMNS} rowTo={(r) => `/calls/${r.id}/show`} defaultSort={{ field: 'at', order: 'DESC' }} />
  );
}
