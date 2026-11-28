// Window manager: create, focus, drag, resize, snap, minimise, maximise.
import { appIcon, winGlyph } from './icons.js';
import { h, errToast } from './ui.js';
import { appById, appForFile, loaders, resolveApp } from './registry.js';

const wins = new Map();
const changeFns = new Set();
let zTop = 100;
let seq = 0;
let activeId = null;
let cascade = 0;

const layer = () => document.getElementById('windows');
const area = () => layer().getBoundingClientRect();
const emit = () => changeFns.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });

function snapPreview(rect) {
  let el = document.getElementById('snap-preview');
  if (!el) { el = h('div', { id: 'snap-preview' }); document.body.append(el); }
  if (!rect) { el.classList.remove('show'); return; }
  Object.assign(el.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
  el.classList.add('show');
}

class Win {
  constructor(app, opts = {}) {
    this.id = `w${++seq}`;
    this.app = app;
    this.appId = app.id;
    this.state = 'normal';
    this.handlers = { close: [], resize: [], focus: [] };
    const a = area();
    const w = Math.min(opts.w || app.w || 900, a.width - 40);
    const hgt = Math.min(opts.h || app.h || 600, a.height - 30);
    const off = (cascade++ % 8) * 28;
    this.b = { x: Math.max(10, Math.round((a.width - w) / 2) - 120 + off), y: Math.max(8, Math.round((a.height - hgt) / 2) - 60 + off), w, h: hgt };
    this.build(opts.title || app.name);
    this.apply();
    if (a.width < 900) this.maximize(true);
  }

  build(title) {
    this.titleEl = h('div', { class: 'win-title' }, title);
    this.maxBtn = h('button', { class: 'win-btn', title: 'Maximize', html: winGlyph('max'), onclick: (e) => { e.stopPropagation(); this.toggleMax(); } });
    const bar = h('div', { class: 'win-bar' },
      h('span', { class: 'win-icon', html: appIcon(this.app.icon, 'win-icon') }),
      this.titleEl,
      h('div', { class: 'win-btns' },
        h('button', { class: 'win-btn', title: 'Minimize', html: winGlyph('min'), onclick: (e) => { e.stopPropagation(); this.minimize(); } }),
        this.maxBtn,
        h('button', { class: 'win-btn close', title: 'Close', html: winGlyph('close'), onclick: (e) => { e.stopPropagation(); this.close(); } })));
    this.body = h('div', { class: 'win-body' });
    this.el = h('div', { class: 'win', dataset: { id: this.id, app: this.appId } }, bar, this.body);
    for (const d of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
      const rs = h('div', { class: `win-rs ${d}` });
      rs.addEventListener('pointerdown', (e) => this.startResize(e, d));
      this.el.append(rs);
    }
    this.el.addEventListener('pointerdown', () => this.focus(), true);
    bar.addEventListener('pointerdown', (e) => { if (!e.target.closest('.win-btn')) this.startDrag(e); });
    bar.addEventListener('dblclick', (e) => { if (!e.target.closest('.win-btn')) this.toggleMax(); });
    bar.addEventListener('contextmenu', async (e) => {
      e.preventDefault();
      const { contextMenu } = await import('./ui.js');
      contextMenu(e.clientX, e.clientY, [
        { label: 'Restore', icon: 'restart', disabled: this.state !== 'max', action: () => this.restore() },
        { label: 'Minimize', icon: 'minus', action: () => this.minimize() },
        { label: 'Maximize', icon: 'fullscreen', disabled: this.state === 'max', action: () => this.maximize() },
        { label: 'Snap left', icon: 'back', action: () => this.snap('left') },
        { label: 'Snap right', icon: 'fwd', action: () => this.snap('right') },
        '-',
        { label: 'Close', icon: 'x', shortcut: 'Alt+F4', action: () => this.close() },
      ]);
    });
    layer().append(this.el);
  }

  on(evt, fn) { this.handlers[evt].push(fn); return this; }
  setTitle(t) { this.titleEl.textContent = t; this.title = t; emit(); }
  get titleText() { return this.titleEl.textContent; }

  apply() {
    const s = this.el.style;
    if (this.state === 'max') {
      const a = area();
      Object.assign(s, { left: '0px', top: '0px', width: a.width + 'px', height: a.height + 'px' });
    } else {
      Object.assign(s, { left: this.b.x + 'px', top: this.b.y + 'px', width: this.b.w + 'px', height: this.b.h + 'px' });
    }
    this.handlers.resize.forEach(fn => fn());
  }

  focus() {
    if (this.state === 'min') { this.state = this.prevState || 'normal'; this.el.style.display = ''; this.el.classList.remove('minimizing'); }
    if (activeId !== this.id) {
      this.el.style.zIndex = ++zTop;
      activeId = this.id;
      wins.forEach(w => w.el.classList.toggle('inactive', w.id !== this.id));
      this.handlers.focus.forEach(fn => fn());
      emit();
    }
  }

  minimize() {
    this.prevState = this.state;
    this.el.classList.add('minimizing');
    setTimeout(() => { if (this.state === 'min') this.el.style.display = 'none'; this.el.classList.remove('minimizing'); }, 190);
    this.state = 'min';
    if (activeId === this.id) { activeId = null; focusTop(this.id); }
    emit();
  }

  maximize(silent) {
    if (this.state === 'max') return;
    this.state = 'max';
    this.el.classList.add('maximized');
    this.maxBtn.innerHTML = winGlyph('restore');
    this.maxBtn.title = 'Restore';
    this.apply();
    if (!silent) emit();
  }

  restore() {
    if (this.state !== 'max') return;
    this.state = 'normal';
    this.el.classList.remove('maximized');
    this.maxBtn.innerHTML = winGlyph('max');
    this.maxBtn.title = 'Maximize';
    this.apply();
    emit();
  }

  toggleMax() { this.state === 'max' ? this.restore() : this.maximize(); }

  snap(side) {
    const a = area();
    if (this.state === 'max') this.restore();
    this.b = side === 'left' ? { x: 0, y: 0, w: Math.round(a.width / 2), h: a.height } : { x: Math.round(a.width / 2), y: 0, w: Math.round(a.width / 2), h: a.height };
    this.apply();
  }

  async close(force = false) {
    if (!force && this.instance?.beforeClose) {
      const ok = await this.instance.beforeClose();
      if (ok === false) return;
    }
    this.handlers.close.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
    this.el.classList.add('closing');
    wins.delete(this.id);
    if (activeId === this.id) { activeId = null; focusTop(); }
    setTimeout(() => this.el.remove(), 140);
    emit();
  }

  startDrag(e) {
    if (e.button !== 0) return;
    const sx = e.clientX, sy = e.clientY;
    const ob = { ...this.b };
    const a = area();
    let moved = false, snapTo = null;
    const shield = h('div', { class: 'drag-shield', style: { cursor: 'default' } });
    document.body.append(shield);
    const move = (ev) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      if (!moved && this.state === 'max') {
        // restore under the cursor
        const ratio = (sx - a.left) / a.width;
        this.state = 'normal';
        this.el.classList.remove('maximized');
        this.maxBtn.innerHTML = winGlyph('max');
        ob.x = sx - a.left - ob.w * ratio; ob.y = 0;
        this.b = { ...ob };
      }
      moved = true;
      this.b.x = ob.x + dx;
      this.b.y = Math.max(0, Math.min(ob.y + dy, a.height - 40));
      this.apply();
      const px = ev.clientX - a.left, py = ev.clientY - a.top;
      snapTo = py <= 2 ? 'max' : px <= 3 ? 'left' : px >= a.width - 4 ? 'right' : null;
      snapPreview(snapTo === 'max' ? { x: a.left + 6, y: a.top + 6, w: a.width - 12, h: a.height - 12 }
        : snapTo === 'left' ? { x: a.left + 6, y: a.top + 6, w: a.width / 2 - 12, h: a.height - 12 }
          : snapTo === 'right' ? { x: a.left + a.width / 2 + 6, y: a.top + 6, w: a.width / 2 - 12, h: a.height - 12 } : null);
    };
    const up = () => {
      shield.remove();
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      snapPreview(null);
      if (!moved) return;
      if (snapTo === 'max') { this.b = { ...this.b, x: Math.max(0, this.b.x), y: 30 }; this.maximize(); } else if (snapTo) this.snap(snapTo);
      else emit();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  startResize(e, dir) {
    e.preventDefault(); e.stopPropagation();
    const sx = e.clientX, sy = e.clientY, ob = { ...this.b };
    const minW = 340, minH = 220;
    const shield = h('div', { class: 'drag-shield', style: { cursor: getComputedStyle(e.target).cursor } });
    document.body.append(shield);
    const move = (ev) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      const b = { ...ob };
      if (dir.includes('e')) b.w = Math.max(minW, ob.w + dx);
      if (dir.includes('s')) b.h = Math.max(minH, ob.h + dy);
      if (dir.includes('w')) { b.w = Math.max(minW, ob.w - dx); b.x = ob.x + ob.w - b.w; }
      if (dir.includes('n')) { b.h = Math.max(minH, ob.h - dy); b.y = Math.max(0, ob.y + ob.h - b.h); if (b.y === 0) b.h = ob.y + ob.h; }
      this.b = b;
      this.apply();
    };
    const up = () => { shield.remove(); removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }
}

function focusTop(excludeId) {
  const vis = [...wins.values()].filter(w => w.state !== 'min' && w.id !== excludeId);
  vis.sort((a, b) => (+b.el.style.zIndex) - (+a.el.style.zIndex));
  if (vis[0]) vis[0].focus(); else { wins.forEach(w => w.el.classList.add('inactive')); emit(); }
}

export const wm = {
  wins,
  onChange(fn) { changeFns.add(fn); return () => changeFns.delete(fn); },
  activeId: () => activeId,
  list: () => [...wins.values()],
  byApp: (appId) => [...wins.values()].filter(w => w.appId === appId),

  async open(appId, args = [], opts = {}) {
    const app = resolveApp(appId) || appById(appId);
    if (!app) { errToast(new Error(`Unknown app: ${appId}`)); return null; }
    if (app.single) {
      const ex = wm.byApp(app.id)[0];
      if (ex) { ex.focus(); if (args?.length && ex.instance?.handleArgs) ex.instance.handleArgs(args); return ex; }
    }
    const win = new Win(app, opts);
    wins.set(win.id, win);
    win.focus();
    emit();
    win.body.append(h('div', { class: 'center grow' }, h('div', { class: 'spinner' })));
    try {
      const mod = await loaders[app.id]();
      win.body.innerHTML = '';
      win.instance = (await mod.default(win, args || [], wm)) || {};
    } catch (e) {
      console.error(e);
      win.body.innerHTML = '';
      win.body.append(h('div', { class: 'empty' }, `Failed to start ${app.name}: ${e.message}`));
    }
    return win;
  },

  openFile(path) {
    return wm.open(appForFile(path), [path]);
  },

  showDesktop() {
    const vis = [...wins.values()].filter(w => w.state !== 'min');
    if (vis.length) vis.forEach(w => w.minimize());
    else wins.forEach(w => w.focus());
  },

  closeAll() { wins.forEach(w => w.close(true)); },
};

addEventListener('resize', () => wins.forEach(w => { if (w.state === 'max') w.apply(); }));
addEventListener('keydown', (e) => {
  if (e.altKey && e.key === 'F4') {
    e.preventDefault();
    const w = wins.get(activeId); if (w) w.close();
  }
});
