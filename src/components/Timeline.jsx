import { useState, useEffect, useCallback } from 'react';
import { IconPhone, IconNote, IconProgressCheck, IconPencil, IconSend } from '@tabler/icons-react';
import { dataProvider } from '../dataProvider';

const ICON = { call: IconPhone, note: IconNote, status: IconProgressCheck, edit: IconPencil };

function when(at) {
  if (!at) return '';
  const d = new Date(at.replace(' ', 'T') + (at.includes('Z') ? '' : 'Z'));
  if (isNaN(d)) return at;
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function Timeline({ leadId, actor }) {
  const [events, setEvents] = useState(null);
  const [note, setNote] = useState('');
  const load = useCallback(() => {
    dataProvider.getTimeline(leadId).then(setEvents).catch(() => setEvents([]));
  }, [leadId]);
  useEffect(() => { load(); }, [load]);

  const addNote = async (e) => {
    e.preventDefault();
    const body = note.trim();
    if (!body) return;
    setNote('');
    await dataProvider.create('activity', { data: { lead_id: Number(leadId), kind: 'note', body, actor } }).catch(() => {});
    load();
  };

  return (
    <div className="t-widget-card t-timeline-card">
      <div className="t-widget-head">Timeline</div>
      <form className="t-note-compose" onSubmit={addNote}>
        <input className="t-edit-input" placeholder="Add a note…" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="t-icon-btn" title="Add note" type="submit"><IconSend size={16} stroke={2} /></button>
      </form>
      <div className="t-timeline">
        {events === null ? (
          <div className="t-timeline-empty">Loading…</div>
        ) : events.length === 0 ? (
          <div className="t-timeline-empty">No activity yet.</div>
        ) : events.map((ev) => {
          const Icon = ICON[ev.type] || IconNote;
          return (
            <div key={ev.id} className="t-tl-item">
              <div className="t-tl-dot"><Icon size={13} stroke={1.8} /></div>
              <div className="t-tl-body">
                <div className="t-tl-head">
                  <span className="t-tl-title">{ev.title}</span>
                  <span className="t-tl-meta">{ev.actor ? `${ev.actor} · ` : ''}{when(ev.at)}</span>
                </div>
                {ev.body && <div className="t-tl-text">{ev.body}</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
