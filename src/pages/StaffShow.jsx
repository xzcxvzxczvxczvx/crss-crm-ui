import { useParams, useNavigate } from 'react-router-dom';
import {
  IconUsers, IconUser, IconAt, IconMail, IconPhone, IconBriefcase, IconCalendar,
} from '@tabler/icons-react';
import { StatusTag } from '../components/StatusTag';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { EditableText, EditableCheckbox } from '../components/Editable';
import { useEditableRecord } from '../useEditableRecord';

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

export function StaffShow() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { record: r, isPending, error, save } = useEditableRecord('staff', id);
  if (isPending) return <div className="t-loading">Loading…</div>;
  if (error) return <div className="t-empty">Error: {String(error.message || error)}</div>;
  if (!r) return <div className="t-empty">Staff member not found.</div>;

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object" onClick={() => navigate('/staff')}>
            <IconUsers size={16} stroke={2} />Staff
          </span>
          <span className="t-bc-sep">{' / '}</span>
        </div>
        <div className="t-record-title">{r.name || `Staff #${r.id}`}</div>
        <div className="t-spacer" />
        {r.active ? <StatusTag value="active" /> : <StatusTag value="inactive" />}
        <ThemeToggle /><UserMenu />
      </div>
      <div className="t-widget-grid">
        <Widget title="Record details">
          <Field icon={IconUser} label="Name"><EditableText value={r.name} onSave={(v) => save('name', v)} /></Field>
          <Field icon={IconAt} label="Username"><EditableText value={r.username} onSave={(v) => save('username', v)} /></Field>
          <Field icon={IconBriefcase} label="Role"><EditableText value={r.role} onSave={(v) => save('role', v)} /></Field>
          <Field icon={IconMail} label="Email"><EditableText value={r.email} onSave={(v) => save('email', v)} /></Field>
          <Field icon={IconPhone} label="Phone"><EditableText value={r.phone} onSave={(v) => save('phone', v)} /></Field>
        </Widget>
        <Widget title="Flags">
          <Field icon={IconBriefcase} label="Executive"><EditableCheckbox value={r.is_executive} onSave={(v) => save('is_executive', v)} label="Executive" /></Field>
          <Field icon={IconUser} label="Active"><EditableCheckbox value={r.active} onSave={(v) => save('active', v)} label="Active" /></Field>
          <Field icon={IconCalendar} label="Created">{r.created || '—'}</Field>
        </Widget>
      </div>
    </>
  );
}
