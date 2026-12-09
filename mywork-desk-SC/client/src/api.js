import axios from 'axios';

// Authentication uses HttpOnly cookies set by the server (nothing is stored in localStorage).
const api = axios.create({ baseURL: '/api', withCredentials: true });
const csrf = () => document.cookie.split('; ').find((c) => c.startsWith('mwd_csrf='))?.split('=')[1];

api.interceptors.request.use((c) => {
  if (c.method && c.method.toLowerCase() !== 'get') { const t = csrf(); if (t) c.headers['X-CSRF-Token'] = decodeURIComponent(t); }
  return c;
});

let refreshing = null;
api.interceptors.response.use((r) => r, async (e) => {
  const cfg = e.config, status = e.response?.status, url = cfg?.url || '';
  if (status === 401 && !cfg._retried && !url.startsWith('/auth/')) {
    cfg._retried = true;
    try {
      refreshing = refreshing || api.post('/auth/refresh').finally(() => { refreshing = null; });
      await refreshing;
      return api(cfg);
    } catch { /* refresh failed: fall through */ }
    if (!location.pathname.startsWith('/login')) { window.dispatchEvent(new Event('mwd:logout')); }
  }
  return Promise.reject(e);
});

export const errMsg = (e) => e?.response?.data?.message || e?.message || 'Something went wrong';
export const errMsgAsync = async (e) => {
  const d = e?.response?.data;
  if (d instanceof Blob) { try { return JSON.parse(await d.text()).message; } catch { return 'Download failed'; } }
  return errMsg(e);
};
export const download = async (url, name, opts = {}) => {
  const res = await api({ url, method: opts.method || 'get', data: opts.data, params: opts.params, responseType: 'blob' });
  const cd = res.headers['content-disposition']?.match(/filename="?([^";]+)"?/)?.[1];
  const a = document.createElement('a'); a.href = URL.createObjectURL(res.data); a.download = cd || name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
export const blobUrl = async (url, opts = {}) => URL.createObjectURL((await api({ url, method: opts.method || 'get', responseType: 'blob' })).data);
export default api;
