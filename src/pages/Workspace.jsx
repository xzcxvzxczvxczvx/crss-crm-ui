import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconLayoutGrid } from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { workspaceProvider as wp } from '../workspaceProvider';

// The workspace hub — rebuilds workspace.getcrss.com's app grid inside this UI (Twenty style).
// Tiles open apps in new tabs as the real hub does; the CRM tile opens this app's /leads.
export function Workspace() {
  const navigate = useNavigate();
  const [me, setMe] = useState(null);

  useEffect(() => { wp.me().then(setMe).catch(() => setMe({ user: {}, tiles: [] })); }, []);

  const openTile = (t) => {
    if (t.key === 'calendar') {
      if (t.href) window.open(t.href, '_blank', 'noopener');
      else navigate('/settings'); // no calendar link set yet -> go set it
      return;
    }
    if (t.internal) {
      // CRM opens in a dedicated named tab ('crss-crm') so it reuses that tab instead of piling up
      // new ones; hub pages (e.g. settings, admin) stay in this tab.
      if (t.key === 'crm') window.open(t.internal, 'crss-crm');
      else navigate(t.internal);
      return;
    }
    if (t.href) window.open(t.href, '_blank', 'noopener');
  };

  const name = me?.user?.name || '';

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object"><IconLayoutGrid size={16} stroke={2} />Workspace</span>
          <span className="t-bc-sep">{' / '}</span>
        </div>
        <div className="t-record-title">CRSS Workspace</div>
        <div className="t-spacer" />
        <ThemeToggle /><UserMenu />
      </div>

      <div className="t-hub">
        <div className="t-hub-hello">
          <h2>Your apps</h2>
          {name && <p className="t-settings-note" style={{ margin: 0 }}>Signed in as {name}</p>}
        </div>
        <div className="t-hub-grid">
          {(me?.tiles || []).map((t) => (
            <button key={t.key} className="t-hub-tile" onClick={() => openTile(t)}>
              <div className="t-hub-ic">{t.icon}</div>
              <b>{t.name}</b>
              <div className="t-hub-desc">
                {t.key === 'calendar' && !t.href ? 'Set your calendar link' : t.desc}
              </div>
              {t.external || t.key === 'crm' || (t.key === 'calendar' && t.href) ? <span className="t-hub-ext">opens in new tab ↗</span> : null}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
