import { IconBuildingSkyscraper } from '@tabler/icons-react';
import { ListView } from './ListView';

const STAGES = ['new', 'contacted', 'qualified', 'customer', 'lost'];

const COLUMNS = [
  { field: 'name', label: 'Company', primary: true },
  { field: 'industry', label: 'Industry', filterText: true },
  { field: 'city', label: 'City', filterText: true },
  { field: 'phone', label: 'Phone' },
  { field: 'employees', label: 'Employees' },
  { field: 'status', label: 'Stage', tag: true, filterOptions: STAGES },
  { field: 'owner', label: 'Owner' },
];

const CREATE_FIELDS = [
  { name: 'name', label: 'Company', required: true },
  { name: 'industry', label: 'Industry' },
  { name: 'city', label: 'City' },
  { name: 'website', label: 'Website' },
  { name: 'phone', label: 'Phone' },
  { name: 'employees', label: 'Employees', type: 'number' },
  { name: 'status', label: 'Stage', type: 'select', options: STAGES, default: 'new' },
  { name: 'owner', label: 'Owner' },
];

export function CompaniesList() {
  return (
    <ListView resource="companies" title="Companies" icon={IconBuildingSkyscraper}
      columns={COLUMNS} rowTo={(r) => `/companies/${r.id}/show`} defaultSort={{ field: 'name', order: 'ASC' }}
      addLabel="Add company" createFields={CREATE_FIELDS}
      bulkStage={{ field: 'status', options: STAGES }} />
  );
}
