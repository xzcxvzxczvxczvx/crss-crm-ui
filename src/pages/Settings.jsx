import { useState, useEffect, useRef, useCallback } from 'react';
import { useGetIdentity } from 'ra-core';
import {
  IconSettings, IconUser, IconLock, IconCalendar, IconLink, IconSun, IconMoon,
} from '@tabler/icons-react';
import { ThemeToggle } from '../components/ThemeToggle';
import { UserMenu } from '../components/UserMenu';
import { workspaceProvider as wp } from '../workspaceProvider';

function Widget({ title, icon: Icon, children }) {
  return (
    <div className="t-widget-card">
      <div className="t-widget-head">{Icon && <Icon size={16} stroke={2} style={{ marginRight: 6 }} />}{title}</div>
      <div className="t-widget-body">{children}</div>
    </div>
  );
}

export function Settings() {
  const { data: identity } = useGetIdentity();
  const [me, setMe] = useState(null);

  // change password
  const [pw, setPw] = useState({ current: '', new: '', confirm: '' });
  const [pwMsg, setPwMsg] = useState({ err: '', ok: '' });

  // calendar link
  const [calUrl, setCalUrl] = useState('');
  const [calMsg, setCalMsg] = useState({ err: '', ok: '' });

  // vanity slug
  const [slug, setSlug] = useState('');
  const [slugBase, setSlugBase] = useState('https://calendar.getcrss.com');
  const [slugAvail, setSlugAvail] = useState('');
  const [slugMsg, setSlugMsg] = useState({ err: '', ok: '' });
  const slugTimer = useRef(null);

  const [themeNow, setThemeNow] = useState(() => document.documentElement.getAttribute('data-theme') || 'light');

  const load = useCallback(() => {
    wp.me().then((d) => {
      setMe(d);
      setCalUrl(d.calendar_url || '');
      setSlug(d.calendar_slug || '');
      if (d.calendar_base) setSlugBase(d.calendar_base);
    }).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  const changePassword = async (e) => {
    e.preventDefault();
    setPwMsg({ err: '', ok: '' });
    try {
      await wp.changePassword(pw);
      setPwMsg({ err: '', ok: 'Password updated ✓' });
      setPw({ current: '', new: '', confirm: '' });
    } catch (err) { setPwMsg({ err: err.message || String(err), ok: '' }); }
  };

  const saveCalendar = async (url) => {
    setCalMsg({ err: '', ok: '' });
    try {
      const r = await wp.setCalendarLink(url);
      setCalUrl(r.calendar_url || '');
      setCalMsg({ err: '', ok: url ? 'Saved ✓' : 'Cleared ✓' });
    } catch (err) { setCalMsg({ err: err.message || String(err), ok: '' }); }
  };

  const checkSlug = useCallback((s) => {
    setSlugAvail('');
    if (!s) return;
    if (me && s === (me.calendar_slug || '')) { setSlugAvail('✓ your current link'); return; }
    wp.checkCalendarSlug(s).then((j) => setSlugAvail(j.available ? '✓ available' : '✗ ' + (j.reason || 'unavailable'))).catch(() => {});
  }, [me]);

  const onSlugChange = (v) => {
    const s = v.trim().toLowerCase();
    setSlug(s);
    clearTimeout(slugTimer.current);
    slugTimer.current = setTimeout(() => checkSlug(s), 300);
  };

  const saveSlug = async (s) => {
    setSlugMsg({ err: '', ok: '' });
    try {
      const r = await wp.setCalendarSlug(s);
      setSlug(r.slug || '');
      setSlugAvail('');
      setSlugMsg({ err: '', ok: s ? 'Saved ✓' : 'Cleared ✓' });
    } catch (err) { setSlugMsg({ err: err.message || String(err), ok: '' }); }
  };

  const slugUrl = slug ? `${slugBase.replace(/^https?:\/\//, '')}/${slug}` : '';

  return (
    <>
      <div className="t-record-header">
        <div className="t-breadcrumb">
          <span className="t-bc-object"><IconSettings size={16} stroke={2} />Settings</span>
          <span className="t-bc-sep">{' / '}</span>
        </div>
        <div className="t-record-title">Account & workspace</div>
        <div className="t-spacer" />
        <ThemeToggle /><UserMenu />
      </div>

      <div className="t-widget-grid">
        <Widget title="Profile" icon={IconUser}>
          <div className="t-field-row">
            <div className="t-field-label"><IconUser size={16} stroke={1.6} /><span>Name</span></div>
            <div className="t-field-value">{me?.user?.name || identity?.fullName || '—'}</div>
          </div>
          <div className="t-field-row">
            <div className="t-field-label"><IconUser size={16} stroke={1.6} /><span>Username</span></div>
            <div className="t-field-value">@{me?.user?.username || identity?.username || '—'}</div>
          </div>
          <div className="t-field-row">
            <div className="t-field-label"><IconUser size={16} stroke={1.6} /><span>Role</span></div>
            <div className="t-field-value">{me?.is_admin ? 'Admin' : 'Member'}</div>
          </div>
        </Widget>

        <Widget title="Change password" icon={IconLock}>
          <form className="t-settings-form" onSubmit={changePassword}>
            <label className="t-settings-field"><span>Current password</span>
              <input type="password" autoComplete="current-password" value={pw.current}
                onChange={(e) => setPw((p) => ({ ...p, current: e.target.value }))} /></label>
            <label className="t-settings-field"><span>New password</span>
              <input type="password" autoComplete="new-password" value={pw.new}
                onChange={(e) => setPw((p) => ({ ...p, new: e.target.value }))} /></label>
            <label className="t-settings-field"><span>Confirm new password</span>
              <input type="password" autoComplete="new-password" value={pw.confirm}
                onChange={(e) => setPw((p) => ({ ...p, confirm: e.target.value }))} /></label>
            <div className="t-settings-actions">
              <button className="t-btn solid" type="submit">Update password</button>
              {pwMsg.ok && <span className="t-settings-ok">{pwMsg.ok}</span>}
            </div>
            {pwMsg.err && <div className="t-login-error">{pwMsg.err}</div>}
            <p className="t-settings-note">Changing your password signs you out of every other device.</p>
          </form>
        </Widget>

        <Widget title="Appearance" icon={themeNow === 'light' ? IconSun : IconMoon}>
          <div className="t-field-row">
            <div className="t-field-label"><IconSun size={16} stroke={1.6} /><span>Theme</span></div>
            <div className="t-field-value">
              <button className="t-btn" onClick={() => {
                const next = (document.documentElement.getAttribute('data-theme') || 'light') === 'light' ? 'dark' : 'light';
                document.documentElement.setAttribute('data-theme', next); setThemeNow(next);
              }}>
                {themeNow === 'light' ? <IconMoon size={14} stroke={2} /> : <IconSun size={14} stroke={2} />}
                Switch to {themeNow === 'light' ? 'dark' : 'light'}
              </button>
            </div>
          </div>
        </Widget>

        <Widget title="Calendar link" icon={IconCalendar}>
          <p className="t-settings-note">Link your own calendar (Google, Outlook, Apple…). The hub's Calendar tile opens this in a new tab.</p>
          <label className="t-settings-field"><span>Calendar link</span>
            <input type="url" inputMode="url" placeholder="https://calendar.google.com/…"
              value={calUrl} onChange={(e) => setCalUrl(e.target.value)} /></label>
          <div className="t-settings-actions">
            <button className="t-btn solid" onClick={() => saveCalendar(calUrl.trim())}>Save</button>
            <button className="t-btn" onClick={() => { setCalUrl(''); saveCalendar(''); }}>Clear</button>
            {calMsg.ok && <span className="t-settings-ok">{calMsg.ok}</span>}
          </div>
          {calMsg.err && <div className="t-login-error">{calMsg.err}</div>}
        </Widget>

        <Widget title="Booking link" icon={IconLink}>
          <p className="t-settings-note">Pick a short, shareable booking link. Visiting it sends people to your calendar link.</p>
          <label className="t-settings-field"><span>Link name</span>
            <div className="t-slug-row">
              <span className="t-settings-note" style={{ whiteSpace: 'nowrap', margin: 0 }}>{slugBase.replace(/^https?:\/\//, '')}/</span>
              <input type="text" autoCapitalize="off" autoComplete="off" spellCheck={false}
                placeholder="your-name" value={slug} onChange={(e) => onSlugChange(e.target.value)} />
            </div>
          </label>
          <div className="t-settings-note" style={{ minHeight: '1em' }}>{slugAvail}</div>
          {slugUrl && <div className="t-field-value"><a href={`https://${slugUrl}`} target="_blank" rel="noreferrer">{slugUrl}</a></div>}
          <div className="t-settings-actions">
            <button className="t-btn solid" onClick={() => saveSlug(slug.trim().toLowerCase())}>Save link</button>
            <button className="t-btn" onClick={() => { setSlug(''); saveSlug(''); }}>Clear</button>
            {slugMsg.ok && <span className="t-settings-ok">{slugMsg.ok}</span>}
          </div>
          {slugMsg.err && <div className="t-login-error">{slugMsg.err}</div>}
        </Widget>
      </div>
    </>
  );
}
