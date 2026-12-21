// Backend-agnostic workspace/account provider (ra-core-independent). Talks to the local API
// (/api -> :8787) using the same bearer token as dataProvider. Its method/response shapes mirror
// crss-cloudflare/workspace's worker.js API (accounts, account_settings, calendar_slug) so the
// whole hub + settings UI can be repointed at a Cloudflare backend by swapping this one object.

import { getToken, setToken } from './dataProvider';

const API = '/api';

async function http(url, opts = {}) {
  const t = getToken();
  const res = await fetch(url, {
    ...opts,
    headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(opts.headers || {}) },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error((data && data.error) || `${res.status} ${res.statusText}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const workspaceProvider = {
  me: () => http(`${API}/account/me`),
  setCalendarLink: (url) =>
    http(`${API}/account/calendar-link`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
    }),
  getCalendarSlug: () => http(`${API}/account/calendar-slug`),
  checkCalendarSlug: (slug) => http(`${API}/account/calendar-slug?check=${encodeURIComponent(slug)}`),
  setCalendarSlug: (slug) =>
    http(`${API}/account/calendar-slug`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug }),
    }),
  changePassword: async (body) => {
    const r = await http(`${API}/account/change-password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (r && r.token) setToken(r.token); // keep THIS session alive at the new session_ver
    return r;
  },

  // ---- generic helpers (reused by the Step-2 pages) ----
  get: (path) => http(`${API}${path}`),
  post: (path, body) => http(`${API}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
  }),

  // ---- bookings ----
  bookingsMine: (from, to) => http(`${API}/bookings/mine?from=${from}&to=${to}`),
  bookingCreate: (d) => http(`${API}/bookings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) }),
  bookingCancelMine: (id) => http(`${API}/bookings/mine`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }),
  bookingsAdmin: (from, to) => http(`${API}/bookings/admin?from=${from}&to=${to}`),
  bookingAdminCreate: (d) => http(`${API}/bookings/admin`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...d, action: 'create' }) }),
  bookingAdminRemove: (id) => http(`${API}/bookings/admin`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }),

  // ---- sale cycle (rep + admin share op names; pass admin=true for /admin/salecycle) ----
  scGet: (admin, op, qs = '') => http(`${API}/${admin ? 'admin/salecycle' : 'salecycle'}/${op}${qs}`),
  scPost: (admin, op, body) => http(`${API}/${admin ? 'admin/salecycle' : 'salecycle'}/${op}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
  }),

  // ---- contracts (admin only) ----
  contractsTree: () => http(`${API}/admin/contracts/tree`),
  contractNode: (body) => http(`${API}/admin/contracts/node`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  contractFile: (body) => http(`${API}/admin/contracts/file`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  contractUpload: (nodeId, name, data_base64) => http(`${API}/admin/contracts/upload?node=${nodeId}&name=${encodeURIComponent(name)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data_base64 }),
  }),
  // download needs the bearer token (admin-gated) -> fetch as a blob, trigger a save.
  contractDownload: async (id, filename) => {
    const t = getToken();
    const res = await fetch(`${API}/admin/contracts/download?id=${id}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
    if (!res.ok) { let m = 'download failed'; try { m = (await res.json()).error || m; } catch {} throw new Error(m); }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename || `contract-${id}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  },

  // ---- dialer (CRM queue / dial logging / dial counts) ----
  crmGet: (op, qs = '') => http(`${API}/crm/${op}${qs}`),
  crmPost: (op, body) => http(`${API}/crm/${op}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
  }),

  // ---- admin worker profile ----
  worker: (username, today, nowHm) => http(`${API}/admin/worker?u=${encodeURIComponent(username)}&today=${today}&now=${encodeURIComponent(nowHm || '00:00')}`),

  // ---- staff unavailable blocks ----
  unavailable: (from, to, staffId) => http(`${API}/unavailable?from=${from}&to=${to}${staffId ? `&staff_id=${staffId}` : ''}`),
  unavailableBlock: (body) => http(`${API}/unavailable`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  unavailableDelete: (id) => http(`${API}/unavailable`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', id }) }),

  // ---- admin area (FEATURES §7) — all admin-only ----
  adminGet: (sub, qs = '') => http(`${API}/admin/${sub}${qs}`),
  adminPost: (sub, body) => http(`${API}/admin/${sub}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
  }),

  // ---- projects ----
  projGet: (admin, op, qs = '') => http(`${API}/${admin ? 'admin/projects' : 'projects/' + op}${admin ? qs : qs}`),
  projPost: (admin, op, body) => http(`${API}/${admin ? 'admin/projects' : 'projects/' + op}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(admin ? { ...body } : body),
  }),
};
