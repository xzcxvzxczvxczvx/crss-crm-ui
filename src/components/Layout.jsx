import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { IconArrowLeft } from '@tabler/icons-react';
import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { Sidebar } from './Sidebar';
import { SearchMenu } from './SearchMenu';

const SearchContext = createContext({ open: () => {} });
export const useSearch = () => useContext(SearchContext);

// Standalone layout for the workspace hub pages: no CRM sidebar.
export function HubLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname } = location;
  // The hub is the first page: no back button there. Sub-pages (/settings, /workspace/admin) show a
  // back button. If the user arrived from inside the app (there is in-app history), go back so they
  // return to the page they came from (e.g. a CRM page); otherwise fall back to the hub.
  const isHome = pathname === '/workspace' || pathname === '/';
  const goBack = () => {
    if (location.key && location.key !== 'default') navigate(-1);
    else navigate('/workspace');
  };
  return (
    <div className={'t-app' + (isHome ? ' t-hub-home' : '')}>
      <main className="t-main t-hub-main">
        {!isHome && (
          <button className="t-hub-back" onClick={goBack} title="Back">
            <IconArrowLeft size={16} stroke={2} />
          </button>
        )}
        <Outlet />
      </main>
    </div>
  );
}

export function Layout() {
  const [searchOpen, setSearchOpen] = useState(false);
  const open = useCallback(() => setSearchOpen(true), []);

  useEffect(() => {
    const h = (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  return (
    <SearchContext.Provider value={{ open }}>
      <div className="t-app">
        <Sidebar />
        <main className="t-main">
          <Outlet />
        </main>
      </div>
      <SearchMenu open={searchOpen} onClose={() => setSearchOpen(false)} />
    </SearchContext.Provider>
  );
}
