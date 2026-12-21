import { useState, useRef, useEffect } from 'react';
import { useLogout, useGetIdentity } from 'ra-core';
import { IconLogout } from '@tabler/icons-react';

const initial = (s) => ((s || '?').trim()[0] || '?').toUpperCase();

export function UserMenu() {
  const logout = useLogout();
  const { data: identity } = useGetIdentity();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const name = identity?.fullName || identity?.username || '?';
  return (
    <div className="t-usermenu" ref={ref}>
      <button className="t-user-avatar" title={name} onClick={() => setOpen((o) => !o)}>
        {initial(name)}
      </button>
      {open && (
        <div className="t-usermenu-pop">
          <div className="t-usermenu-name">{name}</div>
          <div className="t-usermenu-sub">@{identity?.username}{identity?.is_admin ? ' · admin' : ''}</div>
          <button className="t-usermenu-item" onClick={() => logout()}>
            <IconLogout size={14} stroke={2} />Sign out
          </button>
        </div>
      )}
    </div>
  );
}
