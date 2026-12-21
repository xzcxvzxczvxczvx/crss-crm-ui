// Backend-agnostic DataProvider (ra-core shape) against the local API (/api -> :8787).
// Reads are open; writes require a bearer token (see authProvider). Swapping this object
// (and authProvider) for a Cloudflare-backed pair is all that's needed to retarget the UI.
// Live Neon is NEVER contacted here.

const API = '/api';
const TOKEN_KEY = 'crss.token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

const toQuery = (params) => new URLSearchParams(params).toString();

function authHeaders(extra = {}) {
  const t = getToken();
  return { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...extra };
}

async function http(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: authHeaders(opts.headers) });
  const contentRange = res.headers.get('Content-Range');
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = new Error((data && data.error) || `${res.status} ${res.statusText}`);
    err.status = res.status;
    throw err;
  }
  return { data, contentRange };
}

function listQuery(params) {
  const { page = 1, perPage = 25 } = params.pagination || {};
  const { field = 'id', order = 'ASC' } = params.sort || {};
  const rangeStart = (page - 1) * perPage;
  const rangeEnd = rangeStart + perPage - 1;
  return {
    sort: JSON.stringify([field, order]),
    range: JSON.stringify([rangeStart, rangeEnd]),
    filter: JSON.stringify(params.filter || {}),
  };
}

export const dataProvider = {
  getList: async (resource, params) => {
    const { data, contentRange } = await http(`${API}/${resource}?${toQuery(listQuery(params))}`);
    const total = contentRange ? parseInt(contentRange.split('/').pop(), 10) : data.length;
    return { data, total };
  },

  getOne: async (resource, params) => {
    const { data } = await http(`${API}/${resource}/${params.id}`);
    return { data };
  },

  getMany: async (resource, params) => {
    const results = await Promise.all(
      params.ids.map((id) => http(`${API}/${resource}/${id}`).then((r) => r.data))
    );
    return { data: results };
  },

  getManyReference: async (resource, params) => {
    const q = listQuery(params);
    q.filter = JSON.stringify({ ...params.filter, [params.target]: params.id });
    const { data, contentRange } = await http(`${API}/${resource}?${toQuery(q)}`);
    const total = contentRange ? parseInt(contentRange.split('/').pop(), 10) : data.length;
    return { data, total };
  },

  create: async (resource, params) => {
    const { data } = await http(`${API}/${resource}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params.data),
    });
    return { data };
  },

  update: async (resource, params) => {
    const { data } = await http(`${API}/${resource}/${params.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params.data),
    });
    return { data };
  },

  updateMany: async (resource, params) => {
    await Promise.all(params.ids.map((id) =>
      http(`${API}/${resource}/${id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params.data),
      })));
    return { data: params.ids };
  },

  delete: async (resource, params) => {
    const { data } = await http(`${API}/${resource}/${params.id}`, { method: 'DELETE' });
    return { data };
  },

  deleteMany: async (resource, params) => {
    await Promise.all(params.ids.map((id) => http(`${API}/${resource}/${id}`, { method: 'DELETE' })));
    return { data: params.ids };
  },

  // custom: lead timeline
  getTimeline: async (leadId) => (await http(`${API}/leads/${leadId}/timeline`)).data,
};
