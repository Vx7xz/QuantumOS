// UI toolkit: DOM builder, dialogs, menus, toasts, charts, pickers.
import { api, store } from './api.js';
import { glyph, fileIcon } from './icons.js';

// Conditional children (`cond ? el : null`) are common in the apps; never render them as "null".
for (const proto of [Element.prototype, DocumentFragment.prototype]) {
  for (const m of ['append', 'prepend']) {
    const orig = proto[m];
    proto[m] = function (...nodes) { return orig.apply(this, nodes.filter(n => n !== null && n !== undefined && n !== false)); };
  }
}

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
export const frag = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const g = (name, size) => frag(glyph(name, size));

export function btn(label, opts = {}) {
  const b = h('button', { class: 'btn ' + (opts.cls || ''), title: opts.title, onclick: opts.onclick, disabled: opts.disabled });
  if (opts.icon) b.append(g(opts.icon, 16));
  if (label) b.append(h('span', null, label));
  if (!label && opts.icon) b.classList.add('icon');
  return b;
}

export function switchEl(on, onchange) {
  const s = h('div', { class: 'switch' + (on ? ' on' : ''), role: 'switch', tabindex: 0 });
  const toggle = () => { s.classList.toggle('on'); onchange && onchange(s.classList.contains('on')); };
  s.addEventListener('click', toggle);
  s.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } });
  return s;
}

// ------------------------------------------------------------------ formatting
export const fmt = {
  time: (ts) => ts ? new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-',
  datetime: (ts) => ts ? new Date(ts * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-',
  ago(ts) {
    if (!ts) return '-';
    const s = Date.now() / 1000 - ts;
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} d ago`;
  },
  dur(sec) {
    if (sec == null) return '-';
    if (sec < 1) return `${Math.round(sec * 1000)} ms`;
    if (sec < 60) return `${sec.toFixed(1)} s`;
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return m < 60 ? `${m}m ${s}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
  },
  bytes(n) {
    if (n == null) return '-';
    const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
  },
  us: (v) => (typeof v === 'number' ? `${(v * 1e6).toFixed(1)} µs` : '-'),
  pct: (v, d = 2) => (typeof v === 'number' ? `${(v * 100).toFixed(d)}%` : '-'),
  angle(x) {
    const P = Math.PI;
    for (const [n, d] of [[1, 1], [1, 2], [1, 4], [3, 4], [1, 3], [2, 3], [1, 8], [3, 2], [2, 1]]) {
      for (const s of [1, -1]) if (Math.abs(x - s * P * n / d) < 1e-6) return `${s < 0 ? '-' : ''}${n === 1 ? '' : n}π${d === 1 ? '' : '/' + d}`;
    }
    return (+x).toFixed(3).replace(/\.?0+$/, '');
  },
};

export function parseAngle(text) {
  const t = String(text).trim().replace(/π/g, 'pi');
  if (!/^[-+*/().\d\spie]*$/i.test(t)) throw new Error('Invalid angle');
  // eslint-disable-next-line no-new-func
  const v = Function('pi', `"use strict"; return (${t || 0});`)(Math.PI);
  if (!Number.isFinite(v)) throw new Error('Invalid angle');
  return v;
}

export function pill(status) { return h('span', { class: `pill ${status}` }, status); }

// ------------------------------------------------------------------ toasts
let notifyHandler = null;
export function onNotify(fn) { notifyHandler = fn; }

export function toast(title, body = '', kind = 'info', opts = {}) {
  const host = document.getElementById('toasts');
  const icon = { success: 'success', error: 'error', warn: 'warn', info: 'info' }[kind] || 'info';
  const color = { success: 'var(--ok)', error: 'var(--danger)', warn: 'var(--warn)', info: 'var(--accent)' }[kind];
  const el = h('div', { class: 'toast' },
    h('div', { class: 'ti', style: { color }, html: glyph(icon, 22) }),
    h('div', { class: 'grow' }, h('div', { class: 't' }, title), body ? h('div', { class: 'b' }, body) : null));
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 260); };
  el.addEventListener('click', () => { opts.onclick && opts.onclick(); close(); });
  host.append(el);
  while (host.children.length > 4) host.firstChild.remove();
  setTimeout(close, opts.timeout || 5500);
  if (opts.record !== false && notifyHandler) notifyHandler({ title, body, kind, onclick: opts.onclick, app: opts.app, data: opts.data });
}
export const errToast = (e, title = 'Error') => toast(title, e && e.message ? e.message : String(e), 'error');

// ------------------------------------------------------------------ context menu
let ctxEl = null;
export function closeMenu() { if (ctxEl) { ctxEl.remove(); ctxEl = null; } }
export function contextMenu(x, y, items) {
  closeMenu();
  const m = h('div', { class: 'ctx' });
  for (const it of items) {
    if (!it) continue;
    if (it === '-' || it.sep) { m.append(h('div', { class: 'ctx-sep' })); continue; }
    const row = h('div', { class: 'ctx-item' + (it.disabled ? ' disabled' : '') + (it.danger ? ' danger' : '') });
    row.append(it.icon ? g(it.icon, 16) : h('span', { style: { width: '16px' } }));
    row.append(h('span', null, it.label));
    if (it.shortcut) row.append(h('span', { class: 'sc' }, it.shortcut));
    row.addEventListener('click', (e) => { e.stopPropagation(); closeMenu(); it.action && it.action(); });
    m.append(row);
  }
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 6) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 6) + 'px';
  ctxEl = m;
  return m;
}
document.addEventListener('pointerdown', (e) => { if (ctxEl && !ctxEl.contains(e.target)) closeMenu(); }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

// ------------------------------------------------------------------ dialogs
export function dialog({ title, body, buttons = [{ label: 'OK', value: true, primary: true }], wide = false, icon, onMount }) {
  return new Promise((resolve) => {
    const back = h('div', { class: 'modal-back' });
    const modal = h('div', { class: 'modal' + (wide ? ' wide' : '') });
    const head = h('div', { class: 'modal-head' }, icon ? h('span', { html: glyph(icon, 22), style: { color: 'var(--accent)', display: 'flex' } }) : null, title);
    const bodyEl = h('div', { class: 'modal-body' });
    if (typeof body === 'string') bodyEl.append(h('p', null, body)); else if (body) bodyEl.append(body);
    const foot = h('div', { class: 'modal-foot' });
    const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const ctl = { close };
    for (const b of buttons) {
      const el = btn(b.label, { cls: b.primary ? 'primary' : b.danger ? 'danger' : '' });
      el.addEventListener('click', () => {
        const v = typeof b.value === 'function' ? b.value(ctl) : b.value;
        if (v !== undefined) close(v);
      });
      foot.append(el);
    }
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(null); }
      if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') {
        const p = buttons.find(b => b.primary);
        if (p) { e.preventDefault(); const v = typeof p.value === 'function' ? p.value(ctl) : p.value; if (v !== undefined) close(v); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    modal.append(head, bodyEl, foot);
    back.append(modal);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(null); });
    document.body.append(back);
    onMount && onMount(bodyEl, ctl);
    const first = bodyEl.querySelector('input,select,textarea');
    (first || foot.querySelector('.primary'))?.focus();
  });
}
export const alertBox = (title, text, icon = 'info') => dialog({ title, body: text, icon });
export const confirmBox = (title, text, okLabel = 'OK', danger = false) =>
  dialog({ title, body: text, icon: danger ? 'warn' : 'info', buttons: [{ label: 'Cancel', value: false }, { label: okLabel, value: true, primary: !danger, danger }] }).then(v => !!v);
export function promptBox(title, label, value = '', opts = {}) {
  const input = h('input', { class: 'input', value, placeholder: opts.placeholder || '', style: { width: '100%' }, type: opts.type || 'text' });
  const body = h('div', { class: 'col' }, label ? h('div', null, label) : null, input);
  setTimeout(() => { input.focus(); if (opts.selectBase && value.includes('.')) input.setSelectionRange(0, value.lastIndexOf('.')); else input.select(); }, 30);
  return dialog({ title, body, buttons: [{ label: 'Cancel', value: null }, { label: opts.ok || 'OK', primary: true, value: () => input.value }] });
}

// ------------------------------------------------------------------ file dialog
export function fileDialog({ mode = 'open', title, start = '/', name = '', exts = null }) {
  let cwd = start;
  let selected = null;
  const list = h('div', { style: { height: '300px', overflow: 'auto', border: '1px solid var(--border)', borderRadius: '8px', background: 'var(--code-bg)' } });
  const pathEl = h('div', { class: 'mono', style: { fontSize: '12px', color: 'var(--text-dim)' } });
  const nameIn = h('input', { class: 'input grow', value: name, placeholder: 'File name' });
  let resolveDlg;
  const render = async () => {
    pathEl.textContent = cwd;
    list.innerHTML = '';
    let res;
    try { res = await api.fs.list(cwd); } catch (e) { list.append(h('div', { class: 'empty' }, e.message)); return; }
    const rows = [];
    if (cwd !== '/') rows.push({ name: '..', type: 'dir', path: cwd.replace(/\/[^/]+$/, '') || '/', up: true });
    for (const it of res.items) {
      if (it.type === 'file' && exts && !exts.includes(it.ext)) continue;
      rows.push(it);
    }
    if (!rows.length) list.append(h('div', { class: 'empty' }, 'Empty folder'));
    for (const it of rows) {
      const r = h('div', { class: 'side-item' }, h('span', { html: it.up ? glyph('up', 18) : fileIcon(it), style: { width: '20px', height: '20px', display: 'flex' } }), h('span', { class: 'grow' }, it.name));
      r.querySelector('svg').setAttribute('width', 20); r.querySelector('svg').setAttribute('height', 20);
      r.addEventListener('click', () => {
        list.querySelectorAll('.on').forEach(x => x.classList.remove('on'));
        r.classList.add('on');
        selected = it;
        if (it.type === 'file') nameIn.value = it.name;
      });
      r.addEventListener('dblclick', () => {
        if (it.type === 'dir') { cwd = it.path; selected = null; render(); }
        else if (resolveDlg) resolveDlg.close(it.path);
      });
      list.append(r);
    }
  };
  const newFolder = btn('', { icon: 'folder', title: 'New folder', cls: 'sm', onclick: async () => {
    const n = await promptBox('New folder', 'Folder name', 'New folder');
    if (n) { try { await api.fs.mkdir(cwd.replace(/\/$/, '') + '/' + n); render(); } catch (e) { errToast(e); } }
  } });
  const body = h('div', { class: 'col' }, h('div', { class: 'row' }, pathEl, h('span', { class: 'spacer' }), newFolder), list,
    h('div', { class: 'row' }, h('span', { class: 'dim' }, mode === 'save' ? 'Save as' : 'File'), nameIn));
  render();
  return dialog({
    title: title || (mode === 'save' ? 'Save as' : 'Open'), body, wide: true, icon: mode === 'save' ? 'save' : 'open',
    onMount: (_b, ctl) => { resolveDlg = ctl; },
    buttons: [{ label: 'Cancel', value: null }, {
      label: mode === 'save' ? 'Save' : 'Open', primary: true, value: () => {
        if (mode === 'open') {
          if (selected && selected.type === 'dir') { cwd = selected.path; selected = null; render(); return undefined; }
          if (nameIn.value) return (cwd.replace(/\/$/, '') + '/' + nameIn.value);
          return undefined;
        }
        let n = nameIn.value.trim();
        if (!n) return undefined;
        if (exts && !exts.some(x => n.toLowerCase().endsWith('.' + x))) n += '.' + exts[0];
        return n.startsWith('/') ? n : (cwd.replace(/\/$/, '') + '/' + n);
      },
    }],
  });
}

// ------------------------------------------------------------------ backend picker & QPU guard
export function backendSelect(value, opts = {}) {
  const sel = h('select', { class: 'input', title: 'Execution backend', style: { minWidth: opts.width || '190px' } });
  const fill = () => {
    const cur = sel.value || value || store.get('settings').default_backend || 'simulator';
    sel.innerHTML = '';
    sel.append(h('optgroup', { label: 'Local' }, h('option', { value: 'simulator' }, 'Simulator (ideal)')));
    const bs = store.get('backends') || [];
    if (store.get('ibm').state === 'connected' && bs.length) {
      const real = h('optgroup', { label: 'IBM Quantum (real hardware)' });
      real.append(h('option', { value: 'least_busy' }, 'Least busy QPU'));
      for (const b of bs) real.append(h('option', { value: b.name, disabled: !b.operational }, `${b.name} · ${b.num_qubits}q · queue ${b.pending_jobs ?? '?'}`));
      const noisy = h('optgroup', { label: 'Noisy emulator (local, live calibration)' });
      for (const b of bs) noisy.append(h('option', { value: 'noisy:' + b.name }, `Emulate ${b.name}`));
      sel.append(real, noisy);
    }
    sel.value = cur;
    if (sel.value !== cur) sel.value = 'simulator';
  };
  fill();
  const off = store.sub('backends', fill, false);
  const off2 = store.sub('ibm', fill, false);
  sel._dispose = () => { off(); off2(); };
  return sel;
}

export const isQpu = (b) => b && b !== 'simulator' && !b.startsWith('noisy:');

export async function confirmQpu(backend, shots, nCircuits = 1) {
  if (!isQpu(backend)) return true;
  const s = store.get('settings');
  if (s.qpu_confirm === false) return true;
  const u = store.get('usage') || await store.refreshUsage();
  const rem = u && u.usage_remaining_seconds != null ? `${Math.round(u.usage_remaining_seconds)} s of ${u.usage_limit_seconds} s` : 'unknown';
  let dont = false;
  const body = h('div', { class: 'col' },
    h('p', null, `This will run ${nCircuits > 1 ? nCircuits + ' circuits' : 'your circuit'} on real IBM quantum hardware (`, h('b', null, backend === 'least_busy' ? 'least busy QPU' : backend), `, ${shots} shots).`),
    h('p', null, 'It uses QPU time from your IBM Quantum account. Remaining this period: ', h('b', null, rem), '. A small job typically uses 2–5 s.'),
    h('label', { class: 'row', style: { cursor: 'default' } }, h('input', { type: 'checkbox', onchange: (e) => { dont = e.target.checked; } }), 'Don’t ask again'));
  const ok = await dialog({ title: 'Run on a real quantum computer?', body, icon: 'chip', buttons: [{ label: 'Cancel', value: false }, { label: 'Run on QPU', value: true, primary: true }] });
  if (ok && dont) store.saveSettings({ qpu_confirm: false });
  return !!ok;
}

export async function submitJob({ qasm, circuits, backend, shots, name, source, memory, meta }) {
  const n = circuits ? circuits.length : 1;
  if (!(await confirmQpu(backend, shots, n))) return null;
  try {
    const job = await api.run({ qasm, circuits, backend, shots, name, source, memory, meta });
    store.upsertJob(job);
    return job;
  } catch (e) {
    errToast(e, 'Could not submit job');
    return null;
  }
}

// ------------------------------------------------------------------ charts
let tipEl = null;
export function tip(x, y, html) {
  if (!tipEl) { tipEl = h('div', { class: 'chart-tip' }); document.body.append(tipEl); }
  tipEl.innerHTML = html;
  tipEl.style.display = 'block';
  const r = tipEl.getBoundingClientRect();
  tipEl.style.left = Math.min(x + 12, innerWidth - r.width - 4) + 'px';
  tipEl.style.top = Math.max(4, y - r.height - 10) + 'px';
}
export function hideTip() { if (tipEl) tipEl.style.display = 'none'; }

const SVGNS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, v);
  for (const k of kids.flat()) if (k) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}

// counts: {bitstring: n}; ideal: {bitstring: prob} optional
export function histogram(counts, { ideal = null, height = 220, max = 40, sort = 'auto', title = null, isProb = false } = {}) {
  const wrap = h('div', { style: { width: '100%', position: 'relative' } });
  const keys = new Set(Object.keys(counts || {}));
  if (ideal) for (const k of Object.keys(ideal)) if (ideal[k] > 1e-9) keys.add(k);
  const total = Object.values(counts || {}).reduce((a, b) => a + b, 0) || 1;
  let items = [...keys].map(k => ({ k, v: (counts?.[k] || 0) / total, n: counts?.[k] || 0, i: ideal ? (ideal[k] || 0) : null }));
  const nbits = items.length ? items[0].k.length : 0;
  if (sort === 'auto') sort = (items.length <= max && nbits <= 6) ? 'key' : 'value';
  if (sort === 'key') items.sort((a, b) => a.k.localeCompare(b.k));
  else items.sort((a, b) => b.v - a.v || a.k.localeCompare(b.k));
  const hidden = Math.max(0, items.length - max);
  items = items.slice(0, max);
  if (!items.length) { wrap.append(h('div', { class: 'empty' }, 'No data')); return wrap; }
  const W = Math.max(320, items.length * 34 + 60), H = height, padL = 44, padB = nbits > 6 ? 70 : 44, padT = 12;
  const peak = Math.max(...items.map(x => Math.max(x.v, x.i || 0)), 0.01);
  const ymax = Math.min(1, Math.ceil(peak * 10) / 10 || 0.1);
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, preserveAspectRatio: 'none', style: 'display:block' });
  const ih = H - padB - padT, iw = W - padL - 10;
  const nt = Math.round(ymax * 100) % 4 === 0 ? 4 : 5;
  for (let t = 0; t <= nt; t++) {
    const y = padT + ih - ih * t / nt;
    s.append(svg('line', { x1: padL, x2: W - 10, y1: y, y2: y, stroke: 'var(--border)', 'stroke-width': 1 }));
    s.append(svg('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end', 'font-size': 10, fill: 'var(--text-faint)' }, `${Math.round(ymax * t / nt * 100)}%`));
  }
  const bw = iw / items.length;
  items.forEach((it, idx) => {
    const x = padL + idx * bw;
    const bh = ih * it.v / ymax;
    const grp = svg('g', {});
    const r = svg('rect', { x: x + bw * 0.14, y: padT + ih - bh, width: bw * 0.72, height: Math.max(0, bh), rx: 3, fill: 'url(#hgrad)' });
    grp.append(svg('rect', { x, y: padT, width: bw, height: ih, fill: 'transparent' }), r);
    if (it.i !== null) {
      const iy = padT + ih - ih * it.i / ymax;
      grp.append(svg('line', { x1: x + bw * 0.08, x2: x + bw * 0.92, y1: iy, y2: iy, stroke: 'var(--warn)', 'stroke-width': 2, 'stroke-dasharray': '4 2' }));
    }
    const lbl = svg('text', { x: x + bw / 2, y: padT + ih + 14, 'font-size': nbits > 8 ? 9 : 10.5, fill: 'var(--text-dim)', 'font-family': 'var(--mono)', 'text-anchor': nbits > 6 ? 'end' : 'middle', transform: nbits > 6 ? `rotate(-55 ${x + bw / 2} ${padT + ih + 14})` : null }, it.k);
    grp.append(lbl);
    grp.addEventListener('pointermove', (e) => tip(e.clientX, e.clientY, `<b class="mono">|${it.k}⟩</b><br>${isProb ? '' : it.n + ' counts · '}${(it.v * 100).toFixed(2)}%${it.i !== null ? `<br><span style="color:var(--warn)">ideal ${(it.i * 100).toFixed(2)}%</span>` : ''}`));
    grp.addEventListener('pointerleave', hideTip);
    s.append(grp);
  });
  const defs = svg('defs', {}, svg('linearGradient', { id: 'hgrad', x1: 0, y1: 0, x2: 0, y2: 1 }, svg('stop', { offset: 0, 'stop-color': 'var(--accent)' }), svg('stop', { offset: 1, 'stop-color': 'var(--accent-2)' })));
  s.prepend(defs);
  if (title) wrap.append(h('div', { class: 'dim', style: { fontSize: '12px', marginBottom: '4px' } }, title));
  const scroller = h('div', { style: { overflowX: W > 900 ? 'auto' : 'hidden' } });
  if (W > 900) s.setAttribute('width', W);
  scroller.append(s);
  wrap.append(scroller);
  const legend = h('div', { class: 'row', style: { fontSize: '11.5px', color: 'var(--text-dim)', gap: '14px', marginTop: '4px' } },
    h('span', null, isProb ? `exact probabilities · ${keys.size} basis state${keys.size === 1 ? '' : 's'}` : `${total} shots · ${keys.size} outcome${keys.size === 1 ? '' : 's'}`),
    ideal ? h('span', { class: 'row', style: { gap: '5px' } }, h('span', { style: { width: '14px', borderTop: '2px dashed var(--warn)' } }), 'ideal') : null,
    hidden ? h('span', null, `+${hidden} smaller outcomes hidden`) : null);
  wrap.append(legend);
  return wrap;
}

export function emptyState(icon, text, extra) {
  return h('div', { class: 'empty' }, g(icon, 54), h('div', null, text), extra || null);
}

export function debounce(fn, ms) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function copyText(text) {
  navigator.clipboard?.writeText(text).then(() => toast('Copied to clipboard', '', 'success', { record: false, timeout: 1800 }), () => {});
}

export function downloadText(name, text, type = 'text/plain') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
}
