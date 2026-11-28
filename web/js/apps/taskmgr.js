// Task Manager: processes (windows), performance, quantum usage, kernel services and log.
import { api, FINAL, link, store } from '../api.js';
import { appIcon } from '../icons.js';
import { wm } from '../wm.js';
import { btn, fmt, h, pill } from '../ui.js';

export default function taskmgr(win, args) {
  let tab = args?.[0] || 'processes';
  const hist = { cpu: [], mem: [], kcpu: [] };
  const tabs = h('div', { class: 'tabs' });
  const pane = h('div', { class: 'pane pad' });
  win.body.append(tabs, pane);
  let timer = null;
  let perf = null;

  const TABS = [['processes', 'Processes'], ['performance', 'Performance'], ['quantum', 'Quantum'], ['services', 'Services'], ['log', 'Kernel log']];
  function renderTabs() {
    tabs.innerHTML = '';
    for (const [id, l] of TABS) {
      const t = h('div', { class: 'tab' + (tab === id ? ' on' : '') }, l);
      t.addEventListener('click', () => { tab = id; renderTabs(); render(); });
      tabs.append(t);
    }
  }

  async function poll() {
    try {
      perf = await api.get('/api/sys/perf');
      hist.cpu.push(perf.cpu ?? 0); hist.mem.push(perf.mem_percent ?? 0); hist.kcpu.push(perf.kernel_cpu ?? 0);
      for (const k of Object.keys(hist)) if (hist[k].length > 60) hist[k].shift();
    } catch { /* ignore */ }
    if (tab === 'performance' || tab === 'processes') render();
  }

  function graph(data, color, label, value) {
    const c = h('canvas', { class: 'perf-graph' });
    requestAnimationFrame(() => {
      const W = c.clientWidth, H = c.clientHeight, dpr = devicePixelRatio || 1;
      c.width = W * dpr; c.height = H * dpr;
      const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
      ctx.strokeStyle = 'rgba(128,140,170,.15)';
      for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, H * i / 4); ctx.lineTo(W, H * i / 4); ctx.stroke(); }
      if (!data.length) return;
      const step = W / 59;
      ctx.beginPath();
      data.forEach((v, i) => { const x = W - (data.length - 1 - i) * step, y = H - (H * Math.min(100, v) / 100); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
      ctx.lineTo(W, H); ctx.lineTo(W - (data.length - 1) * step, H); ctx.closePath();
      ctx.fillStyle = color.replace('rgb', 'rgba').replace(')', ',.15)'); ctx.fill();
    });
    return h('div', { class: 'card col', style: { gap: '6px' } }, h('div', { class: 'row' }, h('b', { class: 'grow' }, label), h('span', { class: 'dim' }, value)), c);
  }

  function render() {
    pane.innerHTML = '';
    if (tab === 'processes') {
      const tbody = h('tbody');
      for (const w of wm.list()) {
        tbody.append(h('tr', null,
          h('td', null, h('span', { class: 'row' }, h('span', { html: appIcon(w.app.icon), style: { width: '20px', height: '20px', display: 'flex' } }), w.titleText)),
          h('td', null, w.state === 'min' ? 'Minimized' : w.id === wm.activeId() ? 'Active' : 'Running'),
          h('td', { class: 'mono' }, w.id),
          h('td', null, btn('Switch to', { cls: 'sm', onclick: () => w.focus() }), ' ', btn('End task', { cls: 'sm', onclick: () => { w.close(true); render(); } }))));
      }
      const jobsAct = (store.get('jobs') || []).filter(j => !FINAL.has(j.status));
      for (const j of jobsAct) {
        tbody.append(h('tr', null, h('td', null, `⚛ ${j.name} (${j.backend_name})`), h('td', null, pill(j.status)), h('td', { class: 'mono' }, j.id),
          h('td', null, btn('Details', { cls: 'sm', onclick: () => wm.open('jobs', [j.id]) }), ' ', btn('Cancel', { cls: 'sm', onclick: () => api.post(`/api/jobs/${j.id}/cancel`) }))));
      }
      pane.append(h('table', { class: 'grid' }, h('thead', null, h('tr', null, ...['Name', 'Status', 'PID', ''].map(x => h('th', null, x)))), tbody));
      for (const img of pane.querySelectorAll('svg.app-ic')) { img.setAttribute('width', 20); img.setAttribute('height', 20); }
      pane.append(h('div', { class: 'faint', style: { marginTop: '10px', fontSize: '12px' } }, `${wm.list().length} windows · ${jobsAct.length} quantum jobs active · ${perf?.threads ?? '?'} kernel threads`));
    } else if (tab === 'performance') {
      pane.append(h('div', { class: 'grid2' },
        graph(hist.cpu, 'rgb(34,211,238)', 'Host CPU', perf ? `${perf.cpu?.toFixed(0)}%` : '-'),
        graph(hist.mem, 'rgb(167,139,250)', 'Host memory', perf ? `${perf.mem_used_gb?.toFixed(1)} / ${perf.mem_total_gb?.toFixed(1)} GB` : '-'),
        graph(hist.kcpu, 'rgb(52,211,153)', 'QuantumOS kernel CPU', perf ? `${perf.kernel_cpu?.toFixed(1)}%` : '-'),
        h('div', { class: 'card col' }, h('b', null, 'Kernel'), h('div', { class: 'kv' },
          h('span', null, 'Memory (RSS)'), h('span', null, perf ? `${perf.kernel_rss_mb?.toFixed(0)} MB` : '-'),
          h('span', null, 'Threads'), h('span', null, perf?.threads ?? '-'),
          h('span', null, 'Jobs total'), h('span', null, perf?.jobs?.total ?? '-'),
          h('span', null, 'Jobs active'), h('span', null, perf?.jobs?.active ?? '-'),
          h('span', null, 'Network sent / recv'), h('span', null, perf?.net_sent != null ? `${fmt.bytes(perf.net_sent)} / ${fmt.bytes(perf.net_recv)}` : '-')))));
    } else if (tab === 'quantum') {
      renderQuantum();
    } else if (tab === 'services') {
      renderServices();
    } else if (tab === 'log') {
      renderLog();
    }
  }

  async function renderQuantum() {
    const ibm = store.get('ibm');
    const u = await store.refreshUsage(true);
    const bs = store.get('backends') || [];
    if (tab !== 'quantum') return;
    pane.innerHTML = '';
    const card = h('div', { class: 'card col', style: { marginBottom: '12px' } }, h('h3', { style: { margin: 0 } }, 'IBM Quantum usage'));
    if (u) {
      const used = u.usage_consumed_seconds ?? 0, lim = u.usage_limit_seconds;
      card.append(h('div', { class: 'row' }, h('div', { class: 'stat grow' }, h('div', { class: 'v' }, `${(u.usage_remaining_seconds ?? 0).toFixed(1)} s`), h('div', { class: 'l' }, 'QPU time remaining')),
        h('div', { class: 'stat grow' }, h('div', { class: 'v' }, `${used.toFixed(1)} s`), h('div', { class: 'l' }, 'used this period')),
        h('div', { class: 'stat grow' }, h('div', { class: 'v' }, lim ? `${lim} s` : '∞'), h('div', { class: 'l' }, `limit (${ibm.plan || '-'} plan)`))),
        lim ? h('div', { class: 'progress', style: { height: '10px' } }, h('i', { style: { width: `${Math.min(100, 100 * used / lim)}%` } })) : null,
        u.usage_period ? h('div', { class: 'faint', style: { fontSize: '12px' } }, `Period ${u.usage_period.start_time?.slice(0, 10)} → ${u.usage_period.end_time?.slice(0, 10)}`) : null);
    } else card.append(h('div', { class: 'dim' }, 'Usage unavailable (IBM Quantum not connected).'));
    pane.append(card);
    const tbody = h('tbody');
    for (const b of bs) tbody.append(h('tr', null, h('td', null, h('b', null, b.name)), h('td', null, b.num_qubits), h('td', null, b.processor), h('td', null, h('span', { class: 'pill ' + (b.operational ? 'ok' : 'err') }, b.operational ? 'online' : 'offline')), h('td', null, b.pending_jobs ?? '?'),
      h('td', null, h('div', { class: 'progress', style: { width: '140px' } }, h('i', { style: { width: `${Math.min(100, (b.pending_jobs || 0) / 2)}%` } })))));
    pane.append(h('div', { class: 'card' }, h('h3', null, 'Processor queues'), h('table', { class: 'grid' }, h('thead', null, h('tr', null, ...['Backend', 'Qubits', 'Processor', 'Status', 'Pending jobs', 'Load'].map(x => h('th', null, x)))), tbody)));
  }

  async function renderServices() {
    const ibm = store.get('ibm');
    let threads = [];
    try { threads = await api.get('/api/sys/threads'); } catch { /* ignore */ }
    if (tab !== 'services') return;
    pane.innerHTML = '';
    const has = (n) => threads.some(t => t.name.startsWith(n) && t.alive);
    const rows = [
      ['IBM Quantum link', ibm.state === 'connected' ? 'Running' : ibm.state, ibm.state === 'connected' ? `${ibm.channel} · instance ${ibm.instance} · ${ibm.plan}` : (ibm.error || ''), () => api.post('/api/ibm/connect', {})],
      ['Job scheduler', 'Running', 'Thread pool (4 workers) for simulator, emulator and QPU submissions', null],
      ['IBM job poller', has('job-poller') ? 'Running' : 'Stopped', 'Tracks queued QPU jobs every 4 s', null],
      ['Job store', has('job-saver') ? 'Running' : 'Stopped', 'Persists job history to data/jobs.json', null],
      ['Event bus', link.connected ? 'Running' : 'Reconnecting', 'WebSocket push of job / device events to the desktop', null],
      ['File system', 'Running', 'Sandboxed home directory (data/home)', null],
      ['Qiskit Lab kernels', 'Running', 'Per-window Python namespaces', null],
    ];
    const tbody = h('tbody');
    for (const [n, s, d, restart] of rows) {
      tbody.append(h('tr', null, h('td', null, h('b', null, n)), h('td', null, h('span', { class: 'pill ' + (s === 'Running' ? 'ok' : 'warn') }, s)), h('td', { class: 'dim', style: { whiteSpace: 'normal' } }, d),
        h('td', null, restart ? btn('Restart', { cls: 'sm', onclick: async () => { await restart(); renderServices(); } }) : null)));
    }
    pane.append(h('table', { class: 'grid' }, h('thead', null, h('tr', null, ...['Service', 'Status', 'Description', ''].map(x => h('th', null, x)))), tbody));
    pane.append(h('h3', { style: { margin: '18px 0 6px' } }, 'Kernel threads'), h('div', { class: 'row wrap', style: { gap: '6px' } }, ...threads.map(t => h('span', { class: 'tag mono' }, `${t.name} (${t.id})`))));
  }

  async function renderLog() {
    let log = [];
    try { log = await api.get('/api/sys/log', { n: 300 }); } catch { /* ignore */ }
    if (tab !== 'log') return;
    pane.innerHTML = '';
    pane.append(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('span', { class: 'grow dim' }, `${log.length} entries`), btn('Refresh', { cls: 'sm', icon: 'refresh', onclick: renderLog })));
    pane.append(h('pre', { class: 'code', style: { whiteSpace: 'pre-wrap' } }, log.slice().reverse().map(e => `[${new Date(e.ts * 1000).toLocaleTimeString()}] ${e.level.toUpperCase().padEnd(5)} ${e.source.padEnd(7)} ${e.message}`).join('\n')));
  }

  renderTabs(); render(); poll();
  timer = setInterval(poll, 1500);
  win.on('close', () => clearInterval(timer));
  return { handleArgs(a) { if (a[0]) { tab = a[0]; renderTabs(); render(); } } };
}
