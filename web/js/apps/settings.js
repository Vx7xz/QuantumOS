// Settings: IBM Quantum account, quantum defaults, personalisation, system info.
import { api, store } from '../api.js';
import { glyph } from '../icons.js';
import { WALLPAPERS } from '../wallpaper.js';
import { backendSelect, btn, confirmBox, errToast, fmt, h, switchEl, toast } from '../ui.js';

const ACCENTS = ['#22d3ee', '#a78bfa', '#34d399', '#f472b6', '#fbbf24', '#60a5fa', '#f87171', '#2dd4bf'];
const SECTIONS = [['ibm', 'IBM Quantum', 'chip'], ['quantum', 'Quantum defaults', 'sliders'], ['personalize', 'Personalization', 'palette'], ['account', 'Account', 'user'], ['storage', 'Storage', 'disk'], ['system', 'About', 'info']];

export default function settings(win, args) {
  let sec = SECTIONS.some(s => s[0] === args?.[0]) ? args[0] : 'ibm';
  const side = h('div', { class: 'sidebar' });
  const pane = h('div', { class: 'pane pad' });
  win.body.append(h('div', { class: 'split' }, side, pane));
  const save = async (patch, quiet = true) => { try { await store.saveSettings(patch); if (!quiet) toast('Settings saved', '', 'success', { record: false, timeout: 1500 }); } catch (e) { errToast(e); } };

  function renderSide() {
    side.innerHTML = '';
    const s = store.get('settings');
    side.append(h('div', { class: 'row', style: { padding: '8px 8px 14px' } }, h('div', { class: 'avatar', style: { width: '44px', height: '44px', fontSize: '17px' } }, (s.user_name || 'Q').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()),
      h('div', null, h('div', { style: { fontWeight: 600 } }, s.user_name), h('div', { class: 'faint', style: { fontSize: '11.5px' } }, 'Local account'))));
    for (const [id, l, ic] of SECTIONS) {
      const it = h('div', { class: 'side-item' + (sec === id ? ' on' : ''), html: glyph(ic, 18) }, h('span', null, l));
      it.addEventListener('click', () => { sec = id; renderSide(); render(); });
      side.append(it);
    }
  }

  const row = (title, desc, control) => h('div', { class: 'set-row' }, h('div', { class: 'lbl' }, h('div', null, title), desc ? h('div', { class: 'd' }, desc) : null), control);

  async function render() {
    pane.innerHTML = '';
    const s = store.get('settings');
    const title = SECTIONS.find(x => x[0] === sec)[1];
    pane.append(h('h2', { class: 'title', style: { marginBottom: '14px' } }, title));
    if (sec === 'ibm') {
      const ibm = store.get('ibm');
      const stateCls = ibm.state === 'connected' ? 'ok' : ibm.state === 'error' ? 'err' : 'busy';
      pane.append(h('div', { class: 'card col', style: { marginBottom: '12px' } },
        h('div', { class: 'row' }, h('span', { class: 'dot ' + stateCls }), h('b', { class: 'grow' }, ibm.state === 'connected' ? 'Connected to IBM Quantum Platform' : ibm.state === 'error' ? 'Connection failed' : 'Connecting…'),
          btn('Reconnect', { icon: 'refresh', cls: 'sm', onclick: async () => { pane.style.opacity = 0.6; try { await api.post('/api/ibm/connect', {}); } catch (e) { errToast(e); } pane.style.opacity = 1; render(); } })),
        ibm.error ? h('div', { class: 'danger', style: { fontSize: '12.5px' } }, ibm.error) : null,
        h('div', { class: 'kv' },
          h('span', null, 'Channel'), h('span', null, ibm.channel || s.ibm_channel),
          h('span', null, 'Instance'), h('span', null, ibm.instance || '-'),
          h('span', null, 'Plan'), h('span', null, ibm.plan || '-'),
          h('span', null, 'Quantum processors'), h('span', null, (ibm.backends || []).join(', ') || '-'),
          h('span', null, 'API key'), h('span', { class: 'mono' }, `${s.ibm_token || 'not set'} (from ${s.ibm_token_source})`),
          h('span', null, 'Connected since'), h('span', null, ibm.connected_at ? new Date(ibm.connected_at * 1000).toLocaleString() : '-'))));
      const tokIn = h('input', { class: 'input mono grow', type: 'password', placeholder: 'Paste a new IBM Quantum API key', autocomplete: 'off' });
      const instIn = h('input', { class: 'input mono grow', placeholder: 'Instance name or CRN (optional — auto-selected)', value: s.ibm_instance || '' });
      const connectBtn = btn('Save & connect', { icon: 'key', cls: 'primary', onclick: async () => {
        connectBtn.disabled = true;
        try {
          const r = await api.post('/api/ibm/connect', { token: tokIn.value.trim() || undefined, instance: instIn.value.trim() });
          store.set('settings', r.settings);
          if (r.state === 'connected') toast('IBM Quantum connected', `${r.backends.length} QPUs available`, 'success'); else errToast(new Error(r.error || 'Connection failed'));
        } catch (e) { errToast(e); }
        connectBtn.disabled = false; tokIn.value = ''; render();
      } });
      pane.append(h('div', { class: 'card col' }, h('h3', { style: { margin: 0 } }, 'Change account'),
        h('div', { class: 'dim', style: { fontSize: '12.5px' } }, 'Create an API key at quantum.cloud.ibm.com (IBM Quantum Platform). The key is stored only on this computer and never shown to apps.'),
        h('div', { class: 'row' }, tokIn), h('div', { class: 'row' }, instIn), h('div', { class: 'row' }, connectBtn)));
    } else if (sec === 'quantum') {
      const bsel = backendSelect(s.default_backend, { width: '240px' });
      bsel.addEventListener('change', () => save({ default_backend: bsel.value }));
      const shots = h('input', { class: 'input', type: 'number', value: s.default_shots, min: 1, max: 100000, style: { width: '110px' } });
      shots.addEventListener('change', () => save({ default_shots: Math.max(1, Math.min(100000, +shots.value || 1024)) }));
      const opt = h('select', { class: 'input' }, ...[0, 1, 2, 3].map(v => h('option', { value: v, selected: v === s.optimization_level }, `Level ${v}${v === 2 ? ' (default)' : v === 3 ? ' (heaviest)' : v === 0 ? ' (none)' : ''}`)));
      opt.addEventListener('change', () => save({ optimization_level: +opt.value }));
      pane.append(
        row('Default backend', 'Used by apps and the terminal when no backend is given.', bsel),
        row('Default shots', 'Number of repetitions per circuit.', shots),
        row('Transpiler optimization', 'How hard Qiskit optimizes circuits for real hardware.', opt),
        row('Confirm before using a real QPU', 'Ask before spending IBM Quantum time.', switchEl(s.qpu_confirm !== false, (v) => save({ qpu_confirm: v }))),
        row('Notifications', 'Show toasts when jobs complete or fail.', switchEl(s.notifications !== false, (v) => save({ notifications: v }))));
    } else if (sec === 'personalize') {
      const themeSeg = h('div', { class: 'seg' }, ...['dark', 'light'].map(t => { const b = h('button', { class: s.theme === t ? 'on' : '' }, t[0].toUpperCase() + t.slice(1)); b.addEventListener('click', () => save({ theme: t }).then(render)); return b; }));
      const sw = h('div', { class: 'row wrap' }, ...ACCENTS.map(c => { const d = h('div', { class: 'swatch' + (s.accent === c ? ' on' : ''), style: { background: c }, title: c }); d.addEventListener('click', () => save({ accent: c }).then(render)); return d; }),
        (() => { const i = h('input', { type: 'color', value: s.accent, style: { width: '36px', height: '30px', border: 0, background: 'transparent' } }); i.addEventListener('change', () => save({ accent: i.value }).then(render)); return i; })());
      const wps = h('div', { class: 'row wrap' }, ...WALLPAPERS.map(w => { const d = h('div', { class: 'wp-thumb' + (s.wallpaper === w.id ? ' on' : ''), style: { background: w.preview } }, h('span', null, w.name)); d.addEventListener('click', () => save({ wallpaper: w.id }).then(render)); return d; }));
      pane.append(row('Theme', 'Dark or light windows and taskbar.', themeSeg),
        h('div', { class: 'set-row col', style: { alignItems: 'stretch' } }, h('div', null, 'Accent color'), sw),
        h('div', { class: 'set-row col', style: { alignItems: 'stretch' } }, h('div', null, 'Wallpaper'), wps),
        row('Transparency effects', 'Frosted-glass windows and taskbar.', switchEl(s.transparency !== false, (v) => save({ transparency: v }))));
    } else if (sec === 'account') {
      const nameIn = h('input', { class: 'input', value: s.user_name, style: { width: '240px' } });
      nameIn.addEventListener('change', () => save({ user_name: nameIn.value.trim() || 'Quantum User' }, false).then(renderSide));
      pane.append(row('Display name', 'Shown on the lock screen, start menu and terminal prompt.', nameIn),
        row('Show welcome tour', 'Open the Welcome app now.', btn('Open', { onclick: () => import('../wm.js').then(m => m.wm.open('welcome')) })));
    } else if (sec === 'storage') {
      let u;
      try { u = await api.get('/api/fs/usage'); } catch (e) { pane.append(h('div', { class: 'danger' }, e.message)); return; }
      if (sec !== 'storage') return;
      const usedPct = 100 * (1 - u.disk_free / u.disk_total);
      pane.append(h('div', { class: 'card col' },
        h('div', { class: 'row' }, h('b', { class: 'grow' }, 'Local disk'), h('span', { class: 'dim' }, `${fmt.bytes(u.disk_free)} free of ${fmt.bytes(u.disk_total)}`)),
        h('div', { class: 'progress', style: { height: '10px' } }, h('i', { style: { width: `${usedPct}%` } })),
        h('div', { class: 'kv', style: { marginTop: '8px' } }, h('span', null, 'QuantumOS home'), h('span', null, `${fmt.bytes(u.home_bytes)} in ${u.home_files} files`))),
        h('div', { class: 'row', style: { marginTop: '12px' } }, btn('Empty Trash', { icon: 'trash', onclick: async () => { if (await confirmBox('Empty Trash', 'Permanently delete everything in Trash?', 'Empty', true)) { const r = await api.post('/api/fs/empty-trash'); toast('Trash emptied', `${r.removed} item(s)`, 'success'); render(); } } })));
    } else if (sec === 'system') {
      let info;
      try { info = await api.get('/api/sys/info'); } catch (e) { pane.append(h('div', { class: 'danger' }, e.message)); return; }
      if (sec !== 'system') return;
      pane.append(h('div', { class: 'card col' },
        h('div', { class: 'row', style: { gap: '16px' } }, h('div', { html: glyph('atom', 48), style: { color: 'var(--accent)' } }), h('div', null, h('div', { style: { fontSize: '20px', fontWeight: 600 } }, `${info.os_name} ${info.os_version}`), h('div', { class: 'dim' }, `"${info.codename}" — desktop environment for IBM quantum computers`))),
        h('div', { class: 'kv', style: { marginTop: '10px' } },
          h('span', null, 'Kernel'), h('span', null, `Python ${info.python} · FastAPI ${info.fastapi}`),
          h('span', null, 'Quantum SDK'), h('span', null, `Qiskit ${info.qiskit} · IBM Runtime ${info.qiskit_ibm_runtime} · Aer ${info.qiskit_aer} · NumPy ${info.numpy}`),
          h('span', null, 'Host'), h('span', null, `${info.host.os} · ${info.host.machine} · ${info.host.cpu_count} logical CPUs · ${info.host.mem_total_gb.toFixed(1)} GB RAM`),
          h('span', null, 'Uptime'), h('span', null, fmt.dur(info.uptime)),
          h('span', null, 'Display'), h('span', null, `${innerWidth} × ${innerHeight} (${devicePixelRatio}x)`))));
    }
  }

  const off = store.sub('settings', () => { if (['personalize', 'quantum'].includes(sec)) return; renderSide(); }, false);
  const off2 = store.sub('ibm', () => { if (sec === 'ibm') render(); }, false);
  win.on('close', () => { off(); off2(); });
  renderSide(); render();
  return { handleArgs(a) { if (a[0] && SECTIONS.some(s => s[0] === a[0])) { sec = a[0]; renderSide(); render(); } } };
}
