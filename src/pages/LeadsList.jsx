import { IconTargetArrow } from '@tabler/icons-react';
import { ListView } from './ListView';

const STATUSES = ['new', 'contacted', 'qualified', 'won', 'lost', 'dead', 'nurture', 'booked'];

const COLUMNS = [
  { field: 'business', label: 'Business', primary: true },
  { field: 'contact', label: 'Contact' },
  { field: 'phone', label: 'Phone' },
  { field: 'email', label: 'Email' },
  { field: 'city', label: 'City', filterText: true },
  { field: 'industry', label: 'Industry', filterText: true },
  { field: 'status', label: 'Stage', tag: true, filterOptions: STATUSES },
  { field: 'niche', label: 'Niche' },
  { field: 'checked', label: 'Done', checkbox: true, sortable: false, filterBool: true },
];

const CREATE_FIELDS = [
  { name: 'business', label: 'Business', required: true },
  { name: 'contact', label: 'Contact' },
  { name: 'phone', label: 'Phone' },
  { name: 'email', label: 'Email' },
  { name: 'city', label: 'City' },
  { name: 'industry', label: 'Industry' },
  { name: 'status', label: 'Stage', type: 'select', options: STATUSES, default: 'new' },
];

export function LeadsList() {
  return (
    <ListView resource="leads" title="Leads" icon={IconTargetArrow}
      columns={COLUMNS} rowTo={(r) => `/leads/${r.id}/show`}
      defaultSort={{ field: 'id', order: 'ASC' }}
      addLabel="Add lead" createFields={CREATE_FIELDS}
      bulkStage={{ field: 'status', options: STATUSES }} />
  );
}
