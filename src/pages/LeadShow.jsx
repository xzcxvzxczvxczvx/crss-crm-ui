import { useParams, useNavigate } from 'react-router-dom';
import {
  IconTargetArrow, IconBuildingStore, IconUser, IconPhone, IconMail,
  IconMapPin, IconBriefcase, IconWorld, IconTag, IconCalendar,
  IconCurrencyDollar, IconNote, IconDatabase, IconCheckbox,
} from '@tabler/icons-react';
import { StatusTag } from '../components/StatusTag';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { Timeline } from '../components/Timeline';
import {
  EditableText, EditableTextarea, EditableSelect, EditableCheckbox, EditableTags,
} from '../components/Editable';
import { useEditableRecord } from '../useEditableRecord';
import { getUser } from '../authProvider';

const val = (v) => (v === null || v === undefined || v === '' ? null : v);
const STATUSES = ['new', 'contacted', 'qualified', 'won', 'lost', 'dead', 'nurture', 'booked'];

function Field({ icon: Icon, label, children, empty, wrap }) {
  return (
    <div className="t-field-row">
      <div className="t-field-label"><Icon size={16} stroke={1.6} /><span>{label}</span></div>
      <div className={'t-field-value' + (empty ? ' empty' : '') + (wrap ? ' wrap' : '')}>
        {empty ? '—' : children}
      </div>
    </div>
  );
}
function Widget({ title, children }) {
  return (<div className="t-widget-card"><div className="t-widget-head">{title}</div><div className="t-widget-body">{children}</div></div>);
}

export function LeadShow() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { record: r, isPending, error, save } = useEditableRecord('leads', id);
  const actor = getUser()?.username || 'admin';

  if (isPending) return <div className="t-loading">Loading…</div>;
  if (error) return <div className="t-empty">Error: {String(error.message || error)}</div>;
  if (!r) return <div className="t-empty">Lead not found.</div>;

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object" onClick={() => navigate('/leads')}>
            <IconTargetArrow size={16} stroke={2} />Leads
          </span>
          <span className="t-bc-sep">{' / '}</span>
        </div>
        <div className="t-record-title">{r.business || `Lead #${r.id}`}</div>
        <div className="t-spacer" />
        <StatusTag value={r.status} />
        <ThemeToggle /><UserMenu />
      </div>

      <div className="t-widget-grid">
        <Widget title="Record details">
          <Field icon={IconBuildingStore} label="Business"><EditableText value={r.business} onSave={(v) => save('business', v)} /></Field>
          <Field icon={IconUser} label="Contact"><EditableText value={r.contact} onSave={(v) => save('contact', v)} /></Field>
          <Field icon={IconPhone} label="Phone"><EditableText value={r.phone} onSave={(v) => save('phone', v)} href={(v) => `tel:${v}`} /></Field>
          <Field icon={IconMail} label="Email"><EditableText value={r.email} onSave={(v) => save('email', v)} href={(v) => `mailto:${v}`} /></Field>
          <Field icon={IconWorld} label="Website"><EditableText value={r.website} onSave={(v) => save('website', v)} href={(v) => (/^https?:/.test(v) ? v : `https://${v}`)} /></Field>
          <Field icon={IconMapPin} label="City"><EditableText value={r.city} onSave={(v) => save('city', v)} /></Field>
          <Field icon={IconBriefcase} label="Industry"><EditableText value={r.industry} onSave={(v) => save('industry', v)} /></Field>
          <Field icon={IconTag} label="Category"><EditableText value={r.category} onSave={(v) => save('category', v)} /></Field>
        </Widget>

        <Widget title="Pipeline">
          <Field icon={IconTargetArrow} label="Stage">
            <EditableSelect value={r.status} options={STATUSES} onSave={(v) => save('status', v)} render={(v) => <StatusTag value={v} />} />
          </Field>
          <Field icon={IconCheckbox} label="Checked">
            <EditableCheckbox value={r.checked} onSave={(v) => save('checked', v)} label="Checked off" />
          </Field>
          <Field icon={IconCurrencyDollar} label="Deal value">
            <EditableText type="number" value={r.deal_value} onSave={(v) => save('deal_value', v == null ? null : Number(v))} />
          </Field>
          <Field icon={IconCalendar} label="Follow-up"><EditableText value={r.next_followup} onSave={(v) => save('next_followup', v)} /></Field>
          <Field icon={IconUser} label="Owner"><EditableText value={r.owner} onSave={(v) => save('owner', v)} /></Field>
        </Widget>

        <Widget title="Segmentation">
          <Field icon={IconTag} label="Tags"><EditableTags value={r.tags} onSave={(v) => save('tags', v)} /></Field>
          <Field icon={IconTag} label="Niche"><EditableText value={r.niche} onSave={(v) => save('niche', v)} /></Field>
          <Field icon={IconTag} label="Fit"><EditableText value={r.fit} onSave={(v) => save('fit', v)} /></Field>
          <Field icon={IconTag} label="Textable"><EditableText value={r.textable} onSave={(v) => save('textable', v)} /></Field>
        </Widget>

        <Widget title="System">
          <Field icon={IconDatabase} label="Dataset" empty={!val(r.dataset)}>{r.dataset}</Field>
          <Field icon={IconDatabase} label="Source" empty={!val(r.source)}>{r.source}</Field>
          <Field icon={IconCalendar} label="Created" empty={!val(r.created)}>{r.created}</Field>
          <Field icon={IconCalendar} label="Updated" empty={!val(r.updated)}>{r.updated}</Field>
        </Widget>

        <Widget title="Notes">
          <Field icon={IconNote} label="Notes" wrap><EditableTextarea value={r.notes} onSave={(v) => save('notes', v)} /></Field>
        </Widget>

        <Timeline leadId={id} actor={actor} />
      </div>
    </>
  );
}
