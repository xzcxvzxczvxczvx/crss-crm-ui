import { useParams, useNavigate } from 'react-router-dom';
import {
  IconPhone, IconUser, IconTargetArrow, IconNote, IconCalendar, IconActivity,
} from '@tabler/icons-react';
import { StatusTag } from '../components/StatusTag';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { EditableText, EditableTextarea, EditableSelect } from '../components/Editable';
import { useEditableRecord } from '../useEditableRecord';

const OUTCOMES = ['connected', 'voicemail', 'no answer', 'booked', 'not interested'];

const fmt = (at) => {
  if (!at) return '—';
  const d = new Date(String(at).replace(' ', 'T') + (String(at).includes('Z') ? '' : 'Z'));
  return isNaN(d) ? at : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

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

export function CallShow() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { record: r, isPending, error, save } = useEditableRecord('calls', id);
  if (isPending) return <div className="t-loading">Loading…</div>;
  if (error) return <div className="t-empty">Error: {String(error.message || error)}</div>;
  if (!r) return <div className="t-empty">Call not found.</div>;

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object" onClick={() => navigate('/calls')}>
            <IconPhone size={16} stroke={2} />Calls
          </span>
          <span className="t-bc-sep">{' / '}</span>
        </div>
        <div className="t-record-title">Call #{r.id}</div>
        <div className="t-spacer" />
        <StatusTag value={r.outcome} />
        <ThemeToggle /><UserMenu />
      </div>

      <div className="t-widget-grid">
        <Widget title="Call details">
          <Field icon={IconActivity} label="Outcome">
            <EditableSelect value={r.outcome} options={OUTCOMES} onSave={(v) => save('outcome', v)} render={(v) => <StatusTag value={v} />} />
          </Field>
          <Field icon={IconUser} label="Caller"><EditableText value={r.caller} onSave={(v) => save('caller', v)} /></Field>
          <Field icon={IconCalendar} label="When">{fmt(r.at)}</Field>
          <Field icon={IconTargetArrow} label="Lead">
            <span className="t-editable"><a onClick={() => navigate(`/leads/${r.lead_id}/show`)} style={{ cursor: 'pointer' }}>Lead #{r.lead_id}</a></span>
          </Field>
        </Widget>
        <Widget title="Note">
          <Field icon={IconNote} label="Note"><EditableTextarea value={r.note} onSave={(v) => save('note', v)} /></Field>
        </Widget>
      </div>
    </>
  );
}
