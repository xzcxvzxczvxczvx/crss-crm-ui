import { useParams, useNavigate } from 'react-router-dom';
import {
  IconBuildingSkyscraper, IconBuildingStore, IconBriefcase, IconMapPin,
  IconWorld, IconPhone, IconUsers, IconTargetArrow, IconUser, IconNote, IconCalendar,
} from '@tabler/icons-react';
import { StatusTag } from '../components/StatusTag';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { EditableText, EditableTextarea, EditableSelect } from '../components/Editable';
import { useEditableRecord } from '../useEditableRecord';

const STAGES = ['new', 'contacted', 'qualified', 'customer', 'lost'];

function Field({ icon: Icon, label, children }) {
  return (
    <div className="t-field-row">
      <div className="t-field-label"><Icon size={16} stroke={1.6} /><span>{label}</span></div>
      <div className="t-field-value">{children}</div>
    </div>
  );
}
function Widget({ title, children }) {
  return (<div className="t-widget-card"><div className="t-widget-head">{title}</div><div className="t-widget-body">{children}</div></div>);
}

export function CompanyShow() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { record: r, isPending, error, save } = useEditableRecord('companies', id);
  if (isPending) return <div className="t-loading">Loading…</div>;
  if (error) return <div className="t-empty">Error: {String(error.message || error)}</div>;
  if (!r) return <div className="t-empty">Company not found.</div>;

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object" onClick={() => navigate('/companies')}>
            <IconBuildingSkyscraper size={16} stroke={2} />Companies
          </span>
          <span className="t-bc-sep">{' / '}</span>
        </div>
        <div className="t-record-title">{r.name || `Company #${r.id}`}</div>
        <div className="t-spacer" />
        <StatusTag value={r.status} />
        <ThemeToggle /><UserMenu />
      </div>
      <div className="t-widget-grid">
        <Widget title="Record details">
          <Field icon={IconBuildingStore} label="Name"><EditableText value={r.name} onSave={(v) => save('name', v)} /></Field>
          <Field icon={IconBriefcase} label="Industry"><EditableText value={r.industry} onSave={(v) => save('industry', v)} /></Field>
          <Field icon={IconMapPin} label="City"><EditableText value={r.city} onSave={(v) => save('city', v)} /></Field>
          <Field icon={IconWorld} label="Website"><EditableText value={r.website} onSave={(v) => save('website', v)} /></Field>
          <Field icon={IconPhone} label="Phone"><EditableText value={r.phone} onSave={(v) => save('phone', v)} /></Field>
          <Field icon={IconUsers} label="Employees"><EditableText type="number" value={r.employees} onSave={(v) => save('employees', v == null ? null : Number(v))} /></Field>
        </Widget>
        <Widget title="Pipeline">
          <Field icon={IconTargetArrow} label="Stage">
            <EditableSelect value={r.status} options={STAGES} onSave={(v) => save('status', v)} render={(v) => <StatusTag value={v} />} />
          </Field>
          <Field icon={IconUser} label="Owner"><EditableText value={r.owner} onSave={(v) => save('owner', v)} /></Field>
          <Field icon={IconCalendar} label="Created">{r.created || '—'}</Field>
          <Field icon={IconCalendar} label="Updated">{r.updated || '—'}</Field>
        </Widget>
        <Widget title="Notes">
          <Field icon={IconNote} label="Notes"><EditableTextarea value={r.notes} onSave={(v) => save('notes', v)} /></Field>
        </Widget>
      </div>
    </>
  );
}
