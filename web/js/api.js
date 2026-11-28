// Kernel API client + event bus + shared state store.
export const TOKEN = window.QOS_TOKEN;

export class ApiError extends Error {
  constructor(msg, status, data) { super(msg); this.status = status; this.data = data || {}; }
}

async function req(method, url, body) {
  const opt = { method, headers: { 'X-QOS-Token': TOKEN } };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(url, opt); } catch (e) { throw new ApiError('Kernel unreachable. Is QuantumOS running?', 0); }
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { detail: text }; }
  if (!r.ok) {
    let msg = data && data.detail;
    if (Array.isArray(msg)) msg = msg.map(d => d.msg).join('; ');
    throw new ApiError(msg || `HTTP ${r.status}`, r.status, data);
  }
  return data;
}

const q = (params) => {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null) s.set(k, v);
  const t = s.toString();
  return t ? '?' + t : '';
};

export const api = {
  get: (url, params) => req('GET', url + q(params)),
  post: (url, body = {}) => req('POST', url, body),
  del: (url) => req('DELETE', url),
  downloadUrl: (path) => `/api/fs/download${q({ path, token: TOKEN })}`,
  // convenience
  fs: {
    list: (path) => req('GET', '/api/fs/list' + q({ path })),
    read: (path) => req('GET', '/api/fs/read' + q({ path })).then(r => r.content),
    write: (path, content) => req('POST', '/api/fs/write', { path, content }),
    mkdir: (path) => req('POST', '/api/fs/mkdir', { path }),
    move: (src, dst) => req('POST', '/api/fs/move', { src, dst }),
    copy: (src, dst) => req('POST', '/api/fs/copy', { src, dst }),
    remove: (path) => req('POST', '/api/fs/delete', { path }),
    stat: (path) => req('GET', '/api/fs/stat' + q({ path })),
  },
  run: (body) => req('POST', '/api/run', body),
  job: (id) => req('GET', `/api/jobs/${id}`),
};

// ------------------------------------------------------------------ event bus
const listeners = new Map();
export const bus = {
  on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => listeners.get(type).delete(fn);
  },
  emit(type, data) {
    for (const fn of listeners.get(type) || []) { try { fn(data); } catch (e) { console.error(e); } }
    for (const fn of listeners.get('*') || []) { try { fn({ type, ...data }); } catch (e) { console.error(e); } }
  },
};

let ws = null;
let wsRetry = 0;
export const link = { connected: false };

export function connectEvents() {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/events?token=${encodeURIComponent(TOKEN)}`;
  ws = new WebSocket(url);
  ws.onopen = () => { wsRetry = 0; link.connected = true; bus.emit('link', { connected: true }); };
  ws.onmessage = (m) => {
    let evt; try { evt = JSON.parse(m.data); } catch { return; }
    if (evt.type === 'ping') return;
    if (evt.type === 'job' && evt.job) store.upsertJob(evt.job);
    if (evt.type === 'job_deleted') store.removeJob(evt.id);
    if (evt.type === 'ibm' || evt.type === 'hello') { if (evt.status || evt.ibm) store.set('ibm', evt.status || evt.ibm); }
    if (evt.type === 'settings') store.set('settings', evt.settings);
    bus.emit(evt.type, evt);
  };
  ws.onclose = (e) => {
    link.connected = false;
    bus.emit('link', { connected: false });
    if (e.code === 4401) return;
    if (window.__qosShutdown) return;
    setTimeout(connectEvents, Math.min(8000, 500 * 2 ** wsRetry++));
  };
}

// ------------------------------------------------------------------ store
const state = { settings: {}, ibm: { state: 'disconnected' }, jobs: [], backends: [], usage: null };
const subs = new Map();
export const store = {
  get: (k) => state[k],
  set(k, v) { state[k] = v; for (const fn of subs.get(k) || []) { try { fn(v); } catch (e) { console.error(e); } } },
  sub(k, fn, immediate = true) {
    if (!subs.has(k)) subs.set(k, new Set());
    subs.get(k).add(fn);
    if (immediate) fn(state[k]);
    return () => subs.get(k).delete(fn);
  },
  upsertJob(job) {
    const list = state.jobs.slice();
    const i = list.findIndex(j => j.id === job.id);
    if (i >= 0) list[i] = { ...list[i], ...job }; else list.unshift(job);
    list.sort((a, b) => b.created - a.created);
    this.set('jobs', list);
  },
  removeJob(id) { this.set('jobs', state.jobs.filter(j => j.id !== id)); },
  async refreshJobs() { this.set('jobs', await api.get('/api/jobs')); },
  async refreshBackends(refresh = false) {
    if (state.ibm.state !== 'connected') { this.set('backends', []); return []; }
    try { const b = await api.get('/api/ibm/backends', { refresh }); this.set('backends', b); return b; } catch { return state.backends; }
  },
  async refreshUsage(refresh = false) {
    if (state.ibm.state !== 'connected') return null;
    try { const u = await api.get('/api/ibm/usage', { refresh }); this.set('usage', u); return u; } catch { return null; }
  },
  async saveSettings(patch) {
    const s = await api.post('/api/settings', patch);
    this.set('settings', s);
    return s;
  },
};

export const FINAL = new Set(['DONE', 'ERROR', 'CANCELLED']);

// Wait for a job to reach a final state (via events, with polling fallback).
export function waitJob(id, onUpdate) {
  return new Promise((resolve) => {
    let done = false;
    const finish = async () => {
      if (done) return; done = true; off(); clearInterval(t);
      try { resolve(await api.job(id)); } catch { resolve(null); }
    };
    const off = bus.on('job', (e) => {
      if (e.job.id !== id) return;
      onUpdate && onUpdate(e.job);
      if (FINAL.has(e.job.status)) finish();
    });
    const check = async () => {
      try { const j = await api.job(id); if (done) return; onUpdate && onUpdate(j); if (FINAL.has(j.status)) finish(); } catch { /* ignore */ }
    };
    const t = setInterval(check, 6000);
    setTimeout(check, 300);
  });
}
