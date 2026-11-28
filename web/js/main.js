// QuantumOS desktop shell: boot, lock screen, desktop, taskbar, start menu, notifications.
import { api, bus, connectEvents, link, store, FINAL } from './api.js';
import { appIcon, glyph, logo } from './icons.js';
import { APPS, resolveApp } from './registry.js';
import { closeMenu, confirmBox, contextMenu, dialog, errToast, fmt, h, onNotify, promptBox, toast } from './ui.js';
import { setWallpaper } from './wallpaper.js';
import { wm } from './wm.js';

const $ = (id) => document.getElementById(id);
const notifications = [];
let bootInfo = null;

// ------------------------------------------------------------------ theme
function applyTheme(s) {
  const root = document.documentElement;
  root.dataset.theme = s.theme === 'light' ? 'light' : 'dark';
  root.dataset.transparency = s.transparency === false ? 'off' : 'on';
  root.style.setProperty('--accent', s.accent || '#22d3ee');
  const hex = (s.accent || '#22d3ee').replace('#', '');
  const [r, g2, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  const lum = (0.299 * r + 0.587 * g2 + 0.114 * b) / 255;
  root.style.setProperty('--accent-contrast', lum > 0.6 ? '#04111a' : '#ffffff');
  const wp = s.wallpaper || 'quantum-field';
  if (wp !== applyTheme.wp || s.accent !== applyTheme.accent) { setWallpaper(wp, s.accent); applyTheme.wp = wp; applyTheme.accent = s.accent; }
}

// ------------------------------------------------------------------ boot
function bootLog(text, cls = '') {
  const el = h('div', { class: cls }, text);
  $('boot-log').append(el);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function boot() {
  bootLog('[ qkernel ] initializing QuantumOS kernel interface');
  for (let i = 0; i < 40; i++) {
    try { bootInfo = await api.get('/api/boot'); break; } catch (e) { if (i === 0) bootLog('[ qkernel ] waiting for kernel...'); await sleep(500); }
  }
  if (!bootInfo) { bootLog('[ FAILED ] kernel not responding. Start QuantumOS.bat and reload.', 'err'); return; }
  const info = bootInfo.info;
  store.set('settings', bootInfo.settings);
  store.set('ibm', bootInfo.ibm);
  applyTheme(bootInfo.settings);
  bootLog(`[  OK  ] ${info.os_name} ${info.os_version} "${info.codename}"`, 'ok');
  await sleep(120);
  bootLog(`[  OK  ] Qiskit ${info.qiskit} · Runtime ${info.qiskit_ibm_runtime} · Aer ${info.qiskit_aer}`, 'ok');
  connectEvents();
  await sleep(120);
  bootLog('[  OK  ] Event bus online', 'ok');
  await store.refreshJobs().catch(() => {});
  bootLog(`[  OK  ] Job scheduler: ${bootInfo.jobs.total} jobs on record`, 'ok');
  bootLog('[ .... ] Linking IBM Quantum Platform');
  let ibm = store.get('ibm');
  for (let i = 0; i < 50 && (ibm.state === 'connecting' || ibm.state === 'disconnected'); i++) {
    await sleep(300);
    ibm = await api.get('/api/ibm/status').catch(() => ibm);
  }
  store.set('ibm', ibm);
  if (ibm.state === 'connected') {
    bootLog(`[  OK  ] IBM Quantum: instance "${ibm.instance}" (${ibm.plan} plan)`, 'ok');
    const bs = await store.refreshBackends();
    bootLog(`[  OK  ] Quantum processors online: ${bs.map(b => `${b.name} (${b.num_qubits}q)`).join(', ')}`, 'ok');
    store.refreshUsage();
  } else if (ibm.state === 'error') {
    bootLog(`[ WARN ] IBM Quantum link failed: ${ibm.error}`, 'err');
  } else {
    bootLog('[ WARN ] IBM Quantum link still connecting (continuing in background)');
  }
  bootLog('[  OK  ] Starting desktop session', 'ok');
  await sleep(450);
  $('boot').style.opacity = '0';
  setTimeout(() => $('boot').remove(), 650);
  buildDesktop();
  showLock();
}

// ------------------------------------------------------------------ lock screen
function initials(name) { return (name || 'Q').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(); }

function showLock() {
  const lock = $('lock');
  const s = store.get('settings');
  document.body.classList.add('locked');
  lock.className = '';
  lock.innerHTML = '';
  const clock = h('div', { class: 'lock-clock' });
  const date = h('div', { class: 'lock-date' });
  const tick = () => {
    const d = new Date();
    clock.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    date.textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  };
  tick();
  const timer = setInterval(tick, 1000);
  const ibm = store.get('ibm');
  const statusEl = h('div', { class: 'lock-status' }, h('span', { class: 'dot ' + (ibm.state === 'connected' ? 'ok' : ibm.state === 'error' ? 'err' : 'busy') }),
    ibm.state === 'connected' ? `IBM Quantum linked · ${(ibm.backends || []).length} QPUs online` : `IBM Quantum: ${ibm.state}`);
  const signIn = h('button', { class: 'btn primary', style: { width: '160px', height: '36px' } }, 'Sign in');
  const auth = h('div', { class: 'lock-auth' },
    h('div', { class: 'avatar-lg' }, initials(s.user_name)),
    h('div', { class: 'lock-name' }, s.user_name), statusEl, signIn);
  lock.append(h('div', { class: 'lock-time', style: { textAlign: 'center' } }, clock, date), auth, h('div', { class: 'lock-hint' }, 'Click or press any key to unlock'));
  const reveal = () => { if (!lock.classList.contains('auth')) { lock.classList.add('auth'); setTimeout(() => signIn.focus(), 50); } };
  const enter = () => {
    clearInterval(timer);
    document.body.classList.remove('locked');
    lock.classList.add('leaving');
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => { lock.classList.add('hidden'); }, 450);
    $('taskbar').classList.remove('hidden');
    $('desk-widget').classList.remove('hidden');
    if (store.get('settings').first_boot) { wm.open('welcome'); store.saveSettings({ first_boot: false }); }
  };
  const onKey = (e) => { if (lock.classList.contains('auth')) { if (e.key === 'Enter') enter(); } else { e.preventDefault(); reveal(); } };
  lock.addEventListener('click', (e) => { if (!lock.classList.contains('auth')) reveal(); });
  signIn.addEventListener('click', enter);
  document.addEventListener('keydown', onKey, true);
}

export function lockScreen() {
  closeFlyouts();
  $('taskbar').classList.add('hidden');
  $('desk-widget').classList.add('hidden');
  showLock();
}

// ------------------------------------------------------------------ desktop
function buildDesktop() {
  const icons = $('desk-icons');
  const items = [
    ...APPS.filter(a => a.desktop).map(a => ({ id: a.id, label: a.name, icon: a.icon, open: () => wm.open(a.id) })),
    { id: 'trash', label: 'Trash', icon: 'trash', open: () => wm.open('explorer', ['/Trash']) },
  ];
  for (const it of items) {
    const el = h('div', { class: 'desk-icon', tabindex: 0, dataset: { id: it.id } },
      h('div', { class: 'di-img', html: appIcon(it.icon, 'di-img') }), h('div', { class: 'di-label' }, it.label));
    el.addEventListener('click', (e) => {
      if (!e.ctrlKey) icons.querySelectorAll('.selected').forEach(x => x.classList.remove('selected'));
      el.classList.add('selected');
    });
    el.addEventListener('dblclick', it.open);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') it.open(); });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      contextMenu(e.clientX, e.clientY, [{ label: 'Open', icon: 'open', action: it.open }, it.id === 'trash' ? { label: 'Empty Trash', icon: 'trash', action: emptyTrash } : null]);
    });
    icons.append(el);
  }
  const desk = $('desktop');
  desk.addEventListener('pointerdown', (e) => {
    if (e.target === desk || e.target === icons) {
      icons.querySelectorAll('.selected').forEach(x => x.classList.remove('selected'));
      closeFlyouts();
      rubberBand(e);
    }
  });
  desk.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.desk-icon') || e.target.closest('#desk-widget')) return;
    e.preventDefault();
    contextMenu(e.clientX, e.clientY, [
      { label: 'Refresh', icon: 'refresh', action: () => { store.refreshBackends(true); store.refreshUsage(true); } },
      '-',
      { label: 'New circuit', icon: 'plus', action: () => wm.open('composer') },
      { label: 'New text document', icon: 'doc', action: newTextDoc },
      { label: 'Open Terminal here', icon: 'code', action: () => wm.open('terminal') },
      '-',
      { label: 'Personalize', icon: 'palette', action: () => wm.open('settings', ['personalize']) },
      { label: 'Display settings', icon: 'desktop', action: () => wm.open('settings', ['system']) },
    ]);
  });
  buildWidget();
  buildTaskbar();
}

function rubberBand(e) {
  const desk = $('desktop');
  const sx = e.clientX, sy = e.clientY;
  const box = h('div', { id: 'desk-select' });
  desk.append(box);
  const move = (ev) => {
    const x = Math.min(sx, ev.clientX), y = Math.min(sy, ev.clientY), w = Math.abs(ev.clientX - sx), hh = Math.abs(ev.clientY - sy);
    Object.assign(box.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' });
    document.querySelectorAll('.desk-icon').forEach(ic => {
      const r = ic.getBoundingClientRect();
      ic.classList.toggle('selected', r.right > x && r.left < x + w && r.bottom > y && r.top < y + hh);
    });
  };
  const up = () => { box.remove(); removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
}

async function newTextDoc() {
  const n = await promptBox('New text document', 'File name (saved in Documents)', 'New document.txt', { selectBase: true });
  if (!n) return;
  const p = '/Documents/' + n;
  try { await api.fs.write(p, ''); wm.open('editor', [p]); } catch (e) { errToast(e); }
}

async function emptyTrash() {
  if (!(await confirmBox('Empty Trash', 'Permanently delete everything in Trash? This cannot be undone.', 'Empty Trash', true))) return;
  try { const r = await api.post('/api/fs/empty-trash'); toast('Trash emptied', `${r.removed} item(s) deleted`, 'success'); } catch (e) { errToast(e); }
}

function buildWidget() {
  const w = $('desk-widget');
  const render = () => {
    const ibm = store.get('ibm');
    const bs = store.get('backends') || [];
    const u = store.get('usage');
    w.innerHTML = '';
    w.append(h('h4', null, h('span', { class: 'dot ' + (ibm.state === 'connected' ? 'ok' : ibm.state === 'error' ? 'err' : 'busy') }), 'Quantum processors'));
    if (ibm.state !== 'connected') {
      w.append(h('div', { class: 'dim', style: { fontSize: '12.5px' } }, ibm.state === 'error' ? `Link error: ${ibm.error}` : 'Connecting to IBM Quantum…'));
      if (ibm.state === 'error') w.append(h('button', { class: 'btn sm', onclick: () => wm.open('settings', ['ibm']) }, 'Open account settings'));
      return;
    }
    for (const b of bs) {
      w.append(h('div', { class: 'qpu-mini', onclick: () => wm.open('devices', [b.name]) },
        h('span', { class: 'dot ' + (b.operational ? 'ok' : 'err') }),
        h('span', { class: 'nm' }, b.name),
        h('span', { class: 'q' }, `${b.num_qubits}q · ${b.processor}`),
        h('span', { class: 'pill ' + (b.pending_jobs > 20 ? 'warn' : 'ok') }, `queue ${b.pending_jobs ?? '?'}`)));
    }
    if (u && u.usage_limit_seconds) {
      const used = u.usage_limit_seconds - (u.usage_remaining_seconds ?? 0);
      w.append(h('div', { class: 'col', style: { gap: '5px', marginTop: '2px' } },
        h('div', { class: 'row', style: { fontSize: '12px' } }, h('span', { class: 'dim grow' }, 'QPU time this period'), h('b', null, `${Math.round(u.usage_remaining_seconds)} s left`)),
        h('div', { class: 'progress' }, h('i', { style: { width: `${Math.min(100, 100 * used / u.usage_limit_seconds)}%` } }))));
    }
    const active = (store.get('jobs') || []).filter(j => !FINAL.has(j.status));
    if (active.length) {
      w.append(h('div', { class: 'qpu-mini', onclick: () => wm.open('jobs') }, h('span', { class: 'spinner sm' }), h('span', { class: 'nm' }, `${active.length} job${active.length > 1 ? 's' : ''} running`), h('span', { class: 'q' }, active.slice(0, 2).map(j => j.backend_name).join(', '))));
    }
  };
  store.sub('ibm', render); store.sub('backends', render, false); store.sub('usage', render, false); store.sub('jobs', render, false);
  w.addEventListener('contextmenu', (e) => { e.preventDefault(); contextMenu(e.clientX, e.clientY, [{ label: 'Refresh', icon: 'refresh', action: () => { store.refreshBackends(true); store.refreshUsage(true); } }, { label: 'Hide widget', icon: 'x', action: () => w.classList.add('hidden') }]); });
}

// ------------------------------------------------------------------ taskbar
let startEl = null, ncEl = null;

function closeFlyouts() {
  if (startEl) { startEl.remove(); startEl = null; $('tb-start')?.classList.remove('active'); }
  if (ncEl) { ncEl.remove(); ncEl = null; }
  closeMenu();
}

function buildTaskbar() {
  const tb = $('taskbar');
  tb.innerHTML = '';
  const start = h('button', { class: 'tb-btn', id: 'tb-start', title: 'Start (Ctrl+Space)', html: logo() });
  start.addEventListener('click', (e) => { e.stopPropagation(); toggleStart(); });
  const search = h('div', { id: 'tb-search', html: glyph('search', 16) }, h('span', null, 'Search apps & files'));
  search.addEventListener('click', (e) => { e.stopPropagation(); toggleStart(true); });
  const appsEl = h('div', { id: 'tb-apps' });
  const tray = h('div', { id: 'tb-tray' });
  const showDesk = h('div', { id: 'tb-showdesk', title: 'Show desktop', onclick: () => wm.showDesktop() });
  tb.append(start, search, appsEl, tray, showDesk);

  const renderApps = () => {
    appsEl.innerHTML = '';
    const pinned = store.get('settings').pinned || [];
    const running = wm.list();
    const order = [...pinned];
    for (const w of running) if (!order.includes(w.appId)) order.push(w.appId);
    for (const appId of order) {
      const app = APPS.find(a => a.id === appId);
      if (!app) continue;
      const ws = running.filter(w => w.appId === appId);
      const focused = ws.some(w => w.id === wm.activeId());
      const b = h('button', { class: 'tb-btn' + (focused ? ' focused active' : ''), title: ws.length ? ws.map(w => w.titleText).join('\n') : app.name, html: appIcon(app.icon) });
      if (ws.length) b.append(h('span', { class: 'ind' }));
      b.addEventListener('click', () => {
        if (!ws.length) return wm.open(appId);
        if (ws.length === 1) {
          const w = ws[0];
          if (w.id === wm.activeId() && w.state !== 'min') w.minimize(); else w.focus();
          return;
        }
        const r = b.getBoundingClientRect();
        contextMenu(r.left, r.top - 10 - ws.length * 34, ws.map(w => ({ label: w.titleText, icon: 'file', action: () => w.focus() })));
      });
      b.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const isPinned = (store.get('settings').pinned || []).includes(appId);
        contextMenu(e.clientX, e.clientY - 120, [
          { label: app.name, icon: 'star', action: () => wm.open(appId) },
          { label: isPinned ? 'Unpin from taskbar' : 'Pin to taskbar', icon: 'star', action: () => togglePin(appId) },
          ws.length ? { label: ws.length > 1 ? 'Close all windows' : 'Close window', icon: 'x', action: () => ws.forEach(w => w.close()) } : null,
        ]);
      });
      appsEl.append(b);
    }
  };
  wm.onChange(renderApps);
  store.sub('settings', (s) => { renderApps(); applyTheme(s); }, false);
  renderApps();

  // tray: IBM link
  const ibmItem = h('div', { class: 'tray-item', title: 'IBM Quantum' });
  ibmItem.addEventListener('click', () => wm.open('devices'));
  const renderIbm = () => {
    const s = store.get('ibm');
    ibmItem.innerHTML = '';
    ibmItem.append(h('span', { class: 'dot ' + (s.state === 'connected' ? 'ok' : s.state === 'error' ? 'err' : 'busy') }), h('span', { html: glyph('chip', 16) }));
    ibmItem.title = s.state === 'connected' ? `IBM Quantum: connected (${s.instance}, ${s.plan} plan)\nQPUs: ${(s.backends || []).join(', ')}` : `IBM Quantum: ${s.state}${s.error ? '\n' + s.error : ''}`;
  };
  store.sub('ibm', renderIbm);
  // tray: jobs
  const jobsItem = h('div', { class: 'tray-item', title: 'Active jobs', onclick: () => wm.open('jobs') });
  const renderJobs = () => {
    const act = (store.get('jobs') || []).filter(j => !FINAL.has(j.status));
    jobsItem.innerHTML = '';
    jobsItem.classList.toggle('hidden', !act.length);
    jobsItem.append(h('span', { class: 'spinner sm' }), h('span', null, `${act.length} job${act.length === 1 ? '' : 's'}`));
    jobsItem.title = act.map(j => `${j.name} · ${j.backend_name} · ${j.status}`).join('\n');
  };
  store.sub('jobs', renderJobs);
  // tray: quota
  const quota = h('div', { class: 'tray-item', title: 'QPU time remaining', onclick: () => wm.open('taskmgr', ['quantum']) });
  const renderQuota = () => {
    const u = store.get('usage');
    quota.innerHTML = '';
    quota.classList.toggle('hidden', !u || !u.usage_limit_seconds);
    if (!u || !u.usage_limit_seconds) return;
    const rem = u.usage_remaining_seconds ?? 0;
    quota.append(h('span', { html: glyph('clock', 15) }), h('div', { class: 'quota-mini' }, h('i', { style: { width: `${100 * rem / u.usage_limit_seconds}%` } })), h('span', null, `${Math.round(rem)}s`));
    quota.title = `QPU time remaining: ${rem.toFixed(1)} s of ${u.usage_limit_seconds} s (${u.usage_period ? 'period ends ' + (u.usage_period.end_time || '').slice(0, 10) : ''})`;
  };
  store.sub('usage', renderQuota);
  // tray: link
  const linkItem = h('div', { class: 'tray-item hidden', title: 'Kernel link lost — reconnecting', html: glyph('warn', 16) });
  linkItem.style.color = 'var(--warn)';
  bus.on('link', (e) => linkItem.classList.toggle('hidden', e.connected));
  // notifications + clock
  const bell = h('div', { class: 'tray-item', title: 'Notifications', html: glyph('bell', 16) });
  const badge = h('span', { class: 'badge hidden' });
  bell.style.position = 'relative'; bell.append(badge);
  bell.addEventListener('click', (e) => { e.stopPropagation(); toggleNotif(); });
  const clock = h('div', { class: 'tray-item', id: 'tb-clock' });
  clock.addEventListener('click', (e) => { e.stopPropagation(); toggleNotif(); });
  const tick = () => {
    const d = new Date();
    clock.innerHTML = '';
    clock.append(h('span', null, d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })), h('span', null, d.toLocaleDateString()));
  };
  tick(); setInterval(tick, 10000);
  tray.append(linkItem, jobsItem, quota, ibmItem, bell, clock);
  tray._badge = badge;
  onNotify((n) => {
    notifications.unshift({ ...n, ts: Date.now() / 1000, unread: true });
    if (notifications.length > 60) notifications.pop();
    const unread = notifications.filter(x => x.unread).length;
    badge.textContent = unread; badge.classList.toggle('hidden', !unread);
    if (ncEl) renderNotif();
  });
  tray._clearBadge = () => { notifications.forEach(n => (n.unread = false)); badge.classList.add('hidden'); };

  document.addEventListener('pointerdown', (e) => {
    if (startEl && !startEl.contains(e.target) && !e.target.closest('#tb-start') && !e.target.closest('#tb-search')) { startEl.remove(); startEl = null; $('tb-start').classList.remove('active'); }
    if (ncEl && !ncEl.contains(e.target) && !e.target.closest('#tb-clock') && !e.target.closest('.tray-item')) { ncEl.remove(); ncEl = null; }
  });
}

async function togglePin(appId) {
  const s = store.get('settings');
  const pinned = (s.pinned || []).slice();
  const i = pinned.indexOf(appId);
  if (i >= 0) pinned.splice(i, 1); else pinned.push(appId);
  await store.saveSettings({ pinned });
}

// ------------------------------------------------------------------ start menu
function toggleStart(focusSearch = false) {
  if (startEl) { closeFlyouts(); return; }
  closeFlyouts();
  $('tb-start').classList.add('active');
  const s = store.get('settings');
  const input = h('input', { placeholder: 'Type to search apps, files and commands' });
  const grid = h('div', { class: 'st-grid' });
  for (const a of APPS) {
    const el = h('div', { class: 'st-app', title: a.desc, html: appIcon(a.icon) }, h('span', null, a.name));
    el.addEventListener('click', () => { closeFlyouts(); wm.open(a.id); });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); contextMenu(e.clientX, e.clientY, [{ label: 'Open', icon: 'open', action: () => { closeFlyouts(); wm.open(a.id); } }, { label: (s.pinned || []).includes(a.id) ? 'Unpin from taskbar' : 'Pin to taskbar', icon: 'star', action: () => togglePin(a.id) }]); });
    grid.append(el);
  }
  const recentTitle = h('div', { class: 'st-section' }, 'Recent jobs', h('span', { class: 'spacer' }), h('button', { class: 'btn sm ghost', onclick: () => { closeFlyouts(); wm.open('jobs'); } }, 'All jobs ›'));
  const recent = h('div', { class: 'st-recent' });
  const jobs = (store.get('jobs') || []).slice(0, 6);
  if (!jobs.length) recent.append(h('div', { class: 'dim', style: { padding: '6px 10px', gridColumn: '1/-1' } }, 'No jobs yet — open Quantum Composer to run your first circuit.'));
  for (const j of jobs) {
    const el = h('div', { class: 'st-result' }, h('span', { html: appIcon(j.kind === 'qpu' ? 'devices' : 'composer') }), h('div', { class: 'grow' }, h('div', null, j.name), h('div', { class: 'faint', style: { fontSize: '11.5px' } }, `${j.backend_name} · ${j.status} · ${fmt.ago(j.created)}`)));
    el.addEventListener('click', () => { closeFlyouts(); wm.open('jobs', [j.id]); });
    recent.append(el);
  }
  const results = h('div', { class: 'st-results hidden' });
  const pinnedTitle = h('div', { class: 'st-section' }, 'All apps');
  const doSearch = async () => {
    const qv = input.value.trim().toLowerCase();
    const show = !!qv;
    results.classList.toggle('hidden', !show);
    [grid, pinnedTitle, recentTitle, recent].forEach(x => x.classList.toggle('hidden', show));
    if (!show) return;
    results.innerHTML = '';
    const rows = [];
    for (const a of APPS) if ((a.name + ' ' + a.desc + ' ' + a.id).toLowerCase().includes(qv)) rows.push({ icon: appIcon(a.icon), title: a.name, sub: 'App · ' + a.desc, run: () => wm.open(a.id) });
    try {
      const files = await searchFiles(qv);
      for (const f of files) rows.push({ icon: appIcon(f.ext === 'qc' ? 'composer' : f.ext === 'qasm' ? 'editor' : 'notepad'), title: f.name, sub: 'File · ' + f.path, run: () => wm.openFile(f.path) });
    } catch { /* ignore */ }
    for (const b of store.get('backends') || []) if (b.name.includes(qv)) rows.push({ icon: appIcon('devices'), title: b.name, sub: `Quantum processor · ${b.num_qubits} qubits · queue ${b.pending_jobs}`, run: () => wm.open('devices', [b.name]) });
    rows.push({ icon: appIcon('terminal'), title: `Run "${input.value.trim()}" in Terminal`, sub: 'Command', run: () => wm.open('terminal', ['--exec', input.value.trim()]) });
    rows.forEach((r, i) => {
      const el = h('div', { class: 'st-result' + (i === 0 ? ' sel' : ''), html: r.icon }, h('div', { class: 'grow' }, h('div', null, r.title), h('div', { class: 'faint', style: { fontSize: '11.5px' } }, r.sub)));
      el.addEventListener('click', () => { closeFlyouts(); r.run(); });
      el._run = r.run;
      results.append(el);
    });
  };
  input.addEventListener('input', doSearch);
  input.addEventListener('keydown', (e) => {
    const items = [...results.querySelectorAll('.st-result')];
    let i = items.findIndex(x => x.classList.contains('sel'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[i]?.classList.remove('sel');
      i = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[i]?.classList.add('sel'); items[i]?.scrollIntoView({ block: 'nearest' });
    }
    if (e.key === 'Enter' && items[i]) { closeFlyouts(); items[i]._run(); }
    if (e.key === 'Escape') closeFlyouts();
  });
  const user = h('div', { class: 'st-user', onclick: () => { closeFlyouts(); wm.open('settings', ['account']); } }, h('div', { class: 'avatar' }, initials(s.user_name)), h('span', null, s.user_name));
  const power = h('button', { class: 'btn ghost icon', title: 'Power', html: glyph('power', 18) });
  power.addEventListener('click', (e) => {
    e.stopPropagation();
    const r = power.getBoundingClientRect();
    contextMenu(r.left - 150, r.top - 175, [
      { label: 'Lock', icon: 'lock', action: lockScreen },
      { label: document.fullscreenElement ? 'Exit full screen' : 'Full screen', icon: 'fullscreen', action: toggleFullscreen },
      '-',
      { label: 'Restart', icon: 'restart', action: restart },
      { label: 'Shut down', icon: 'power', action: shutdown },
    ]);
  });
  startEl = h('div', { class: 'flyout', id: 'start' },
    h('div', { class: 'st-search', html: glyph('search', 16) }, input),
    pinnedTitle, grid, recentTitle, recent, results,
    h('div', { class: 'st-foot' }, user, power));
  startEl.querySelector('.st-search').append(input);
  document.body.append(startEl);
  setTimeout(() => input.focus(), 20);
  if (focusSearch) input.focus();
}

let fileIndex = null, fileIndexAt = 0;
async function searchFiles(qv) {
  if (!fileIndex || Date.now() - fileIndexAt > 15000) {
    fileIndex = [];
    const walk = async (p, d) => {
      const r = await api.fs.list(p);
      for (const it of r.items) {
        if (it.type === 'dir') { if (d < 3 && it.path !== '/Trash') await walk(it.path, d + 1); } else fileIndex.push(it);
      }
    };
    await walk('/', 0);
    fileIndexAt = Date.now();
  }
  return fileIndex.filter(f => f.name.toLowerCase().includes(qv)).slice(0, 8);
}

// ------------------------------------------------------------------ notification center
function toggleNotif() {
  if (ncEl) { closeFlyouts(); return; }
  closeFlyouts();
  ncEl = h('div', { class: 'flyout', id: 'notif-center' });
  document.body.append(ncEl);
  renderNotif();
  $('tb-tray')._clearBadge();
}

function renderNotif() {
  ncEl.innerHTML = '';
  const list = h('div', { class: 'nc-list' });
  ncEl.append(h('div', { class: 'nc-head' }, h('span', { class: 'grow' }, 'Notifications'),
    h('button', { class: 'btn sm ghost', onclick: () => { notifications.length = 0; renderNotif(); } }, 'Clear all')), list);
  if (!notifications.length) list.append(h('div', { class: 'dim', style: { padding: '14px 6px', textAlign: 'center' } }, 'No new notifications'));
  for (const n of notifications) {
    const color = { success: 'var(--ok)', error: 'var(--danger)', warn: 'var(--warn)' }[n.kind] || 'var(--accent)';
    const el = h('div', { class: 'nc-item' }, h('span', { style: { color }, html: glyph(n.kind === 'success' ? 'success' : n.kind === 'error' ? 'error' : 'info', 18) }),
      h('div', { class: 'grow' }, h('div', { class: 't' }, n.title), n.body ? h('div', { class: 'b' }, n.body) : null, h('div', { class: 'tm' }, fmt.ago(n.ts))));
    el.addEventListener('click', () => { if (n.onclick) n.onclick(); else if (n.app) wm.open(n.app, n.data?.job ? [n.data.job] : []); closeFlyouts(); });
    list.append(el);
  }
  // calendar
  const d = new Date();
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const startDay = (first.getDay() + 6) % 7;
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const cal = h('div', { class: 'cal-grid' }, ...['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(x => h('div', { class: 'h' }, x)));
  const prevDays = new Date(d.getFullYear(), d.getMonth(), 0).getDate();
  for (let i = 0; i < startDay; i++) cal.append(h('div', { class: 'd o' }, prevDays - startDay + i + 1));
  for (let i = 1; i <= days; i++) cal.append(h('div', { class: 'd' + (i === d.getDate() ? ' today' : '') }, i));
  ncEl.append(h('div', { class: 'nc-cal' }, h('div', { style: { fontWeight: 600, marginBottom: '8px' } }, d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })), cal));
}

// ------------------------------------------------------------------ power
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {});
}

async function restart() {
  if (!(await confirmBox('Restart', 'Restart the QuantumOS desktop session? Open windows will close. Running quantum jobs continue in the kernel.', 'Restart'))) return;
  document.body.append(h('div', { class: 'shutdown-screen' }, h('div', { class: 'col', style: { alignItems: 'center', gap: '18px' } }, h('div', { class: 'spinner' }), 'Restarting…')));
  setTimeout(() => location.reload(), 900);
}

async function shutdown() {
  const active = (store.get('jobs') || []).filter(j => !FINAL.has(j.status));
  const note = active.length ? ` ${active.length} job(s) are still active; QPU jobs keep running on IBM Quantum and will be picked up on next boot.` : '';
  if (!(await confirmBox('Shut down', 'Shut down QuantumOS? This stops the local kernel.' + note, 'Shut down', true))) return;
  window.__qosShutdown = true;
  wm.closeAll();
  const scr = h('div', { class: 'shutdown-screen' }, h('div', { class: 'col', style: { alignItems: 'center', gap: '18px' } }, h('div', { class: 'spinner' }), 'Shutting down…'));
  document.body.append(scr);
  try { await api.post('/api/power/shutdown'); } catch { /* ignore */ }
  setTimeout(() => { scr.innerHTML = ''; scr.append(h('div', null, 'QuantumOS has shut down.', h('br'), h('span', { style: { fontSize: '14px', opacity: 0.6 } }, 'It is now safe to close this window. Start again with QuantumOS.bat.'))); }, 1500);
}

export const power = { lock: lockScreen, restart, shutdown, fullscreen: toggleFullscreen };
window.QOS = { wm, api, store, power };

// ------------------------------------------------------------------ global events
bus.on('notify', (e) => {
  if (store.get('settings').notifications === false) return;
  toast(e.title, e.body, e.kind, { app: e.app, data: e.data, onclick: e.app ? () => wm.open(e.app, e.data?.job ? [e.data.job] : []) : null });
});
bus.on('ibm', () => { store.refreshBackends(); store.refreshUsage(); });
bus.on('job', (e) => { if (e.job.status === 'DONE' && e.job.kind === 'qpu') store.refreshUsage(true); });
setInterval(() => { if (store.get('ibm').state === 'connected') store.refreshBackends(true); }, 60000);

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey && e.code === 'Space') || (e.key === 'Meta' && !e.repeat)) {
    if ($('lock').classList.contains('hidden')) { e.preventDefault(); toggleStart(); }
  }
  if (e.key === 'Escape') closeFlyouts();
});
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest('input, textarea, [contenteditable], .term, pre, .code')) e.preventDefault();
});

boot();
