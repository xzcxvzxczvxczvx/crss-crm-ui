// Backend-agnostic AuthProvider (ra-core shape) against the local API (/api -> :8787).
// Models the workspace unified-accounts sign-in: username + bcrypt password_hash + is_admin.
// Swap the fetch targets for a Cloudflare backend and the rest of the UI is unchanged.

import { getToken, setToken } from './dataProvider';

const API = '/api';
const USER_KEY = 'crss.user';

const saveUser = (u) => (u ? localStorage.setItem(USER_KEY, JSON.stringify(u)) : localStorage.removeItem(USER_KEY));
export const getUser = () => { try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; } };

export const authProvider = {
  login: async ({ username, password }) => {
    const res = await fetch(`${API}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Sign-in failed');
    setToken(body.token);
    saveUser(body.user);
    return body.user;
  },

  logout: async () => {
    setToken(null);
    saveUser(null);
  },

  checkAuth: async () => {
    if (!getToken()) throw new Error('Not authenticated');
    const res = await fetch(`${API}/auth/me`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) { setToken(null); saveUser(null); throw new Error('Session expired'); }
    const body = await res.json();
    saveUser(body.user);
    return body.user;
  },

  checkError: async (error) => {
    if (error && (error.status === 401 || error.status === 403)) {
      setToken(null); saveUser(null);
      throw new Error('Session expired');
    }
  },

  getIdentity: async () => {
    const u = getUser();
    if (!u) throw new Error('No identity');
    return { id: u.id, fullName: u.name, username: u.username, is_admin: u.is_admin };
  },

  getPermissions: async () => (getUser()?.is_admin ? 'admin' : 'user'),
};
