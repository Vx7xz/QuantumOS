// File Explorer for the QuantumOS home directory.
import { api } from '../api.js';
import { fileIcon, glyph } from '../icons.js';
import { appForFile } from '../registry.js';
import { wm } from '../wm.js';
import { btn, confirmBox, contextMenu, emptyState, errToast, fmt, h, promptBox, toast } from '../ui.js';

const PLACES = [['/', 'Home', 'home'], ['/Circuits', 'Circuits', 'atom'], ['/Results', 'Results', 'chart'], ['/Documents', 'Documents', 'doc'], ['/Lab', 'Lab', 'code'], ['/Trash', 'Trash', 'trash']];

export default function explorer(win, args) {
  let cwd = args?.[0] || '/';
  const back = [], fwd = [];
  let items = [];
  let sel = new Set();
  let mode = 'grid';
  let clipboard = null;
  const pathBar = h('div', { class: 'fx-path' });
  const searchIn = h('input', { class: 'input', placeholder: 'Search this folder', style: { width: '200px' } });
  const backB = btn('', { icon: 'back', cls: 'ghost', title: 'Back', onclick: () => { if (back.length) { fwd.push(cwd); go(back.pop(), false); } } });
  const fwdB = btn('', { icon: 'fwd', cls: 'ghost', title: 'Forward', onclick: () => { if (fwd.length) { back.push(cwd); go(fwd.pop(), false); } } });
  const upB = btn('', { icon: 'up', cls: 'ghost', title: 'Up', onclick: () => { if (cwd !== '/') go(cwd.replace(/\/[^/]+$/, '') || '/'); } });
  const tb1 = h('div', { class: 'toolbar' }, backB, fwdB, upB, btn('', { icon: 'refresh', cls: 'ghost', title: 'Refresh', onclick: () => load() }), pathBar, searchIn);
  const tb2 = h('div', { class: 'toolbar' },
    btn('New folder', { icon: 'folder', cls: 'ghost', onclick: () => newFolder() }),
    btn('New file', { icon: 'file', cls: 'ghost', onclick: () => newFile() }),
    btn('Upload', { icon: 'upload', cls: 'ghost', onclick: () => upload() }),
    h('div', { class: 'sep' }),
    btn('Rename', { icon: 'edit', cls: 'ghost', onclick: () => rename() }),
    btn('Delete', { icon: 'trash', cls: 'ghost', onclick: () => del() }),
    h('span', { class: 'spacer' }),
    btn('', { icon: 'grid', cls: 'ghost', title: 'Icons', onclick: () => { mode = 'grid'; render(); } }),
    btn('', { icon: 'list', cls: 'ghost', title: 'Details', onclick: () => { mode = 'list'; render(); } }));
  const side = h('div', { class: 'sidebar' });
  const main = h('div', { class: 'pane', tabindex: 0 });
  const status = h('div', { class: 'statusbar' });
  win.body.append(tb1, tb2, h('div', { class: 'split' }, side, main), status);

  const fileInput = h('input', { type: 'file', multiple: true, style: { display: 'none' } });
  win.body.append(fileInput);

  function renderSide() {
    side.innerHTML = '';
    side.append(h('div', { class: 'side-head' }, 'Quick access'));
    for (const [p, label, icon] of PLACES) {
      const it = h('div', { class: 'side-item' + (cwd === p ? ' on' : ''), html: glyph(icon, 18) }, h('span', null, label));
      it.addEventListener('click', () => go(p));
      side.append(it);
    }
    side.append(h('div', { class: 'side-head' }, 'Quantum'));
    for (const [label, app, icon] of [['Job results', 'jobs', 'chart'], ['QPU devices', 'devices', 'chip']]) {
      const it = h('div', { class: 'side-item', html: glyph(icon, 18) }, h('span', null, label));
      it.addEventListener('click', () => wm.open(app));
      side.append(it);
    }
  }

  function renderPath() {
    pathBar.innerHTML = '';
    const parts = cwd.split('/').filter(Boolean);
    const crumb = (label, p) => { const c = h('span', { class: 'fx-crumb' }, label); c.addEventListener('click', () => go(p)); return c; };
    pathBar.append(h('span', { html: glyph('home', 15), style: { display: 'flex', color: 'var(--text-dim)' } }), crumb('Home', '/'));
    let acc = '';
    for (const p of parts) { acc += '/' + p; pathBar.append(h('span', { class: 'faint' }, '›'), crumb(p, acc)); }
  }

  async function go(p, record = true) {
    if (record && p !== cwd) { back.push(cwd); fwd.length = 0; }
    cwd = p; sel.clear(); searchIn.value = '';
    await load();
  }

  async function load() {
    try {
      const r = await api.fs.list(cwd);
      items = r.items;
    } catch (e) { items = []; errToast(e); }
    win.setTitle(`${cwd === '/' ? 'Home' : cwd.split('/').pop()} — File Explorer`);
    renderSide(); renderPath(); render();
  }

  function visible() {
    const q = searchIn.value.trim().toLowerCase();
    return q ? items.filter(i => i.name.toLowerCase().includes(q)) : items;
  }

  function render() {
    main.innerHTML = '';
    const vis = visible();
    backB.disabled = !back.length; fwdB.disabled = !fwd.length; upB.disabled = cwd === '/';
    if (!vis.length) main.append(emptyState('folder', cwd === '/Trash' ? 'Trash is empty.' : 'This folder is empty.'));
    if (cwd === '/Trash' && items.length) main.prepend(h('div', { class: 'row', style: { padding: '10px 14px 0' } }, h('span', { class: 'dim grow' }, 'Items in Trash are deleted permanently when you empty it or delete them here.'), btn('Empty Trash', { cls: 'sm danger', onclick: emptyTrash })));
    if (mode === 'grid') {
      const grid = h('div', { class: 'fx-grid' });
      for (const it of vis) {
        const el = h('div', { class: 'fx-item' + (sel.has(it.path) ? ' sel' : ''), title: `${it.name}\n${it.type === 'dir' ? 'Folder' : fmt.bytes(it.size)} · ${new Date(it.modified * 1000).toLocaleString()}`, html: fileIcon(it) }, h('div', { class: 'nm' }, it.name));
        bindItem(el, it);
        grid.append(el);
      }
      main.append(grid);
    } else {
      const tbody = h('tbody');
      for (const it of vis) {
        const tr = h('tr', { class: 'fx-list' + (sel.has(it.path) ? ' sel' : '') },
          h('td', null, h('span', { html: fileIcon(it) }), it.name), h('td', null, new Date(it.modified * 1000).toLocaleString()),
          h('td', null, it.type === 'dir' ? 'Folder' : (it.ext || '').toUpperCase() + ' file'), h('td', null, it.type === 'dir' ? '' : fmt.bytes(it.size)));
        tr.querySelector('svg').setAttribute('width', 18); tr.querySelector('svg').setAttribute('height', 18);
        bindItem(tr, it);
        tbody.append(tr);
      }
      main.append(h('table', { class: 'grid' }, h('thead', null, h('tr', null, ...['Name', 'Modified', 'Type', 'Size'].map(x => h('th', null, x)))), tbody));
    }
    const nsel = sel.size;
    status.innerHTML = '';
    status.append(h('span', null, `${vis.length} item${vis.length === 1 ? '' : 's'}`), nsel ? h('span', null, `${nsel} selected`) : null, h('span', { class: 'spacer' }), h('span', null, cwd));
  }

  function bindItem(el, it) {
    el.addEventListener('click', (e) => {
      if (!e.ctrlKey) sel.clear();
      if (sel.has(it.path) && e.ctrlKey) sel.delete(it.path); else sel.add(it.path);
      render();
    });
    el.addEventListener('dblclick', () => open(it));
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!sel.has(it.path)) { sel.clear(); sel.add(it.path); render(); }
      const isFile = it.type === 'file';
      contextMenu(e.clientX, e.clientY, [
        { label: 'Open', icon: 'open', action: () => open(it) },
        isFile && it.ext === 'qasm' ? { label: 'Open in Composer', icon: 'atom', action: () => wm.open('composer', [it.path]) } : null,
        isFile && ['qasm', 'qc', 'txt', 'json', 'py', 'md'].includes(it.ext) && it.ext !== 'qc' ? { label: 'Edit in QASM Studio', icon: 'code', action: () => wm.open('editor', [it.path]) } : null,
        isFile && it.ext === 'qasm' ? { label: 'Run in Terminal', icon: 'play', action: () => wm.open('terminal', ['--exec', `run "${it.path}"`]) } : null,
        isFile && it.ext === 'py' ? { label: 'Open in Qiskit Lab', icon: 'code', action: () => wm.open('lab', [it.path]) } : null,
        isFile ? { label: 'Download', icon: 'download', action: () => { const a = h('a', { href: api.downloadUrl(it.path), download: it.name }); document.body.append(a); a.click(); a.remove(); } } : null,
        '-',
        { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', action: () => { clipboard = { op: 'copy', paths: [...sel] }; } },
        { label: 'Cut', icon: 'copy', shortcut: 'Ctrl+X', action: () => { clipboard = { op: 'move', paths: [...sel] }; } },
        { label: 'Rename', icon: 'edit', shortcut: 'F2', action: rename },
        { label: cwd === '/Trash' ? 'Delete permanently' : 'Delete', icon: 'trash', shortcut: 'Del', danger: true, action: del },
      ]);
    });
  }

  main.addEventListener('click', (e) => { if (e.target === main || e.target.classList.contains('fx-grid')) { sel.clear(); render(); } });
  main.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.fx-item, tr')) return;
    e.preventDefault();
    contextMenu(e.clientX, e.clientY, [
      { label: 'New folder', icon: 'folder', action: newFolder },
      { label: 'New circuit (.qasm)', icon: 'atom', action: () => newFile('circuit.qasm') },
      { label: 'New text file', icon: 'doc', action: () => newFile('notes.txt') },
      { label: 'Paste', icon: 'copy', disabled: !clipboard, action: paste },
      '-',
      { label: 'Refresh', icon: 'refresh', action: load },
      { label: 'Open Terminal', icon: 'code', action: () => wm.open('terminal', ['--exec', `cd "${cwd}"`]) },
    ]);
  });
  main.addEventListener('keydown', (e) => {
    if (e.key === 'Delete') del();
    if (e.key === 'F2') rename();
    if (e.key === 'Enter' && sel.size === 1) { const it = items.find(i => sel.has(i.path)); if (it) open(it); }
    if (e.key === 'Backspace') upB.click();
    if (e.ctrlKey && e.key === 'a') { e.preventDefault(); items.forEach(i => sel.add(i.path)); render(); }
    if (e.ctrlKey && e.key === 'c' && sel.size) clipboard = { op: 'copy', paths: [...sel] };
    if (e.ctrlKey && e.key === 'x' && sel.size) clipboard = { op: 'move', paths: [...sel] };
    if (e.ctrlKey && e.key === 'v') paste();
  });
  searchIn.addEventListener('input', render);

  function open(it) {
    if (it.type === 'dir') { go(it.path); return; }
    wm.open(appForFile(it.path), [it.path]);
  }
  const join = (name) => (cwd === '/' ? '' : cwd) + '/' + name;
  async function newFolder() {
    const n = await promptBox('New folder', 'Folder name', 'New folder');
    if (!n) return;
    try { await api.fs.mkdir(join(n)); load(); } catch (e) { errToast(e); }
  }
  async function newFile(def = 'circuit.qasm') {
    const n = await promptBox('New file', 'File name', def, { selectBase: true });
    if (!n) return;
    const content = n.endsWith('.qasm') ? 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\ncreg c[2];\n\nh q[0];\ncx q[0],q[1];\nmeasure q -> c;\n' : '';
    try { await api.post('/api/fs/write', { path: join(n), content, overwrite: false }); await load(); wm.open(appForFile(join(n)), [join(n)]); } catch (e) { errToast(e); }
  }
  async function rename() {
    if (sel.size !== 1) return;
    const p = [...sel][0];
    const old = p.split('/').pop();
    const n = await promptBox('Rename', 'New name', old, { selectBase: true });
    if (!n || n === old) return;
    try { await api.fs.move(p, join(n)); sel.clear(); load(); } catch (e) { errToast(e); }
  }
  async function del() {
    if (!sel.size) return;
    const perm = cwd === '/Trash';
    if (perm && !(await confirmBox('Delete permanently', `Permanently delete ${sel.size} item(s)? This cannot be undone.`, 'Delete', true))) return;
    try { for (const p of sel) await api.fs.remove(p); if (!perm) toast('Moved to Trash', `${sel.size} item(s)`, 'info', { record: false, timeout: 2200 }); sel.clear(); load(); } catch (e) { errToast(e); }
  }
  async function paste() {
    if (!clipboard) return;
    try {
      for (const p of clipboard.paths) {
        const name = p.split('/').pop();
        let target = join(name);
        if (clipboard.op === 'copy' && items.some(i => i.name === name)) target = join(name.replace(/(\.[^.]*)?$/, ' copy$1'));
        if (clipboard.op === 'copy') await api.fs.copy(p, target); else await api.fs.move(p, target);
      }
      if (clipboard.op === 'move') clipboard = null;
      load();
    } catch (e) { errToast(e); }
  }
  async function emptyTrash() {
    if (!(await confirmBox('Empty Trash', 'Permanently delete everything in Trash? This cannot be undone.', 'Empty Trash', true))) return;
    try { await api.post('/api/fs/empty-trash'); load(); } catch (e) { errToast(e); }
  }
  function upload() { fileInput.value = ''; fileInput.click(); }
  fileInput.addEventListener('change', async () => {
    for (const f of fileInput.files) {
      if (f.size > 10 * 1024 * 1024) { errToast(new Error(`${f.name} is larger than 10 MB`)); continue; }
      const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.readAsDataURL(f); });
      try { await api.post('/api/fs/write', { path: join(f.name), content: b64, base64: true }); } catch (e) { errToast(e); }
    }
    load();
  });
  main.addEventListener('dragover', (e) => { e.preventDefault(); });
  main.addEventListener('drop', async (e) => {
    e.preventDefault();
    if (!e.dataTransfer.files.length) return;
    fileInput.files = e.dataTransfer.files;
    fileInput.dispatchEvent(new Event('change'));
  });

  load();
  return { handleArgs(a) { if (a[0]) go(a[0]); } };
}
