import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { CoreAdminContext, useAuthState } from 'ra-core';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/dm-mono/400.css';
import { dataProvider } from './dataProvider';
import { authProvider } from './authProvider';
import { Layout, HubLayout } from './components/Layout';
import { LeadsList } from './pages/LeadsList';
import { LeadShow } from './pages/LeadShow';
import { CompaniesList } from './pages/CompaniesList';
import { CompanyShow } from './pages/CompanyShow';
import { CallsList } from './pages/CallsList';
import { CallShow } from './pages/CallShow';
import { StaffList } from './pages/StaffList';
import { StaffShow } from './pages/StaffShow';
import { Settings } from './pages/Settings';
import { Bookings } from './pages/Bookings';
import { SaleCycle } from './pages/SaleCycle';
import { Contracts } from './pages/Contracts';
import { Projects } from './pages/Projects';
import { Dialer } from './pages/Dialer';
import { Scripts } from './pages/Scripts';
import { Worker } from './pages/Worker';
import { Workspace } from './pages/Workspace';
import { CrmHome } from './pages/CrmHome';
import { WorkspaceAdmin } from './pages/WorkspaceAdmin';
import { AdminAdmins } from './pages/AdminAdmins';
import { AdminEmployees } from './pages/AdminEmployees';
import { AdminHiring } from './pages/AdminHiring';
import { AdminImportLeads } from './pages/AdminImportLeads';
import { AdminRefill } from './pages/AdminRefill';
import { AdminCategories } from './pages/AdminCategories';
import { AdminTeam } from './pages/AdminTeam';
import { AdminActivity } from './pages/AdminActivity';
import { Login } from './pages/Login';
import './styles/theme.css';
import './styles/app.css';

function RequireAuth({ children }) {
  const { isPending, authenticated } = useAuthState();
  const location = useLocation();
  if (isPending) return <div className="t-loading">Loading…</div>;
  if (!authenticated) return <Navigate to="/login" replace state={{ from: location }} />;
  return children;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth><HubLayout /></RequireAuth>}>
        <Route path="/" element={<Navigate to="/workspace" replace />} />
        <Route path="/workspace" element={<Workspace />} />
        <Route path="/workspace/admin" element={<WorkspaceAdmin />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route path="/crm" element={<CrmHome />} />
        <Route path="/crm/settings" element={<Settings />} />
        <Route path="/leads" element={<LeadsList />} />
        <Route path="/leads/:id/show" element={<LeadShow />} />
        <Route path="/companies" element={<CompaniesList />} />
        <Route path="/companies/:id/show" element={<CompanyShow />} />
        <Route path="/calls" element={<CallsList />} />
        <Route path="/calls/:id/show" element={<CallShow />} />
        <Route path="/staff" element={<StaffList />} />
        <Route path="/staff/:id/show" element={<StaffShow />} />
        <Route path="/workers/:username" element={<Worker />} />
        <Route path="/dialer" element={<Dialer />} />
        <Route path="/scripts" element={<Scripts />} />
        <Route path="/bookings" element={<Bookings />} />
        <Route path="/salecycle" element={<SaleCycle />} />
        <Route path="/contracts" element={<Contracts />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/admin/admins" element={<AdminAdmins />} />
        <Route path="/admin/employees" element={<AdminEmployees />} />
        <Route path="/admin/hiring" element={<AdminHiring />} />
        <Route path="/admin/import" element={<AdminImportLeads />} />
        <Route path="/admin/refill" element={<AdminRefill />} />
        <Route path="/admin/categories" element={<AdminCategories />} />
        <Route path="/admin/team" element={<AdminTeam />} />
        <Route path="/admin/activity" element={<AdminActivity />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <CoreAdminContext dataProvider={dataProvider} authProvider={authProvider}>
        <App />
      </CoreAdminContext>
    </BrowserRouter>
  </React.StrictMode>
);
