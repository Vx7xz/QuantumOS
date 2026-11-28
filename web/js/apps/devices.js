// QPU Devices: IBM quantum processors, live status, calibration heat-maps on the qubit topology.
import { api, store } from '../api.js';
import { wm } from '../wm.js';
import { btn, emptyState, errToast, fmt, h, hideTip, svg, tip, toast } from '../ui.js';

const METRICS = {
  T1: { label: 'T1 relaxation', fmt: fmt.us, good: 'high' },
  T2: { label: 'T2 dephasing', fmt: fmt.us, good: 'high' },
  readout_error: { label: 'Readout error', fmt: (v) => fmt.pct(v, 2), good: 'low' },
  sx_error: { label: '√X gate error', fmt: (v) => fmt.pct(v, 3), good: 'low' },
};

function colorScale(t) {
  // t in [0,1], 0 = bad (red) .. 1 = good (cyan/green)
  t = Math.max(0, Math.min(1, t));
  const stops = [[248, 113, 113], [251, 191, 36], [52, 211, 153], [34, 211, 238]];
  const x = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  const c = stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f));
  return `rgb(${c.join(',')})`;
}

export default function devices(win, args) {
  let selName = args?.[0] || null;
  let metric = 'T1';
  const detailCache = {};
  const list = h('div', { class: 'dev-list' });
  const pane = h('div', { class: 'pane pad' });
  win.body.append(h('div', { class: 'split' }, list, pane));

  function renderList() {
    list.innerHTML = '';
    const ibm = store.get('ibm');
    list.append(h('div', { class: 'row', style: { padding: '2px 2px 6px' } }, h('b', { class: 'grow' }, 'IBM Quantum processors'), btn('', { icon: 'refresh', cls: 'sm', title: 'Refresh', onclick: () => { store.refreshBackends(true); if (selName) loadDetail(selName, true); } })));
    if (ibm.state !== 'connected') {
      list.append(h('div', { class: 'card col' }, h('div', { class: ibm.state === 'error' ? 'danger' : 'dim' }, ibm.state === 'error' ? ibm.error : 'Connecting to IBM Quantum…'),
        btn('Account settings', { cls: 'sm', onclick: () => wm.open('settings', ['ibm']) })));
    }
    const bs = store.get('backends') || [];
    for (const b of bs) {
      const card = h('div', { class: 'dev-card' + (b.name === selName ? ' on' : '') },
        h('div', { class: 'row' }, h('span', { class: 'dot ' + (b.operational ? 'ok' : 'err') }), h('span', { class: 'nm grow' }, b.name), h('span', { class: 'pill ' + (b.operational ? 'ok' : 'err') }, b.operational ? 'online' : 'offline')),
        h('div', { class: 'dim', style: { fontSize: '12px' } }, `${b.num_qubits} qubits · ${b.processor || 'IBM QPU'}`),
        h('div', { class: 'row', style: { fontSize: '12px' } }, h('span', { class: 'grow dim' }, 'Pending jobs'), h('b', null, b.pending_jobs ?? '?')),
        h('div', { class: 'progress' }, h('i', { style: { width: `${Math.min(100, (b.pending_jobs || 0) / 2)}%` } })));
      card.addEventListener('click', () => { selName = b.name; renderList(); loadDetail(b.name); });
      list.append(card);
    }
    const sim = h('div', { class: 'dev-card' }, h('div', { class: 'row' }, h('span', { class: 'dot ok' }), h('span', { class: 'nm grow' }, 'Local simulators')),
      h('div', { class: 'dim', style: { fontSize: '12px', lineHeight: 1.45 } }, 'Aer ideal simulator (up to 30 qubits) and noisy emulators of every QPU built from today’s calibration data. Free and instant.'));
    list.append(sim);
    if (!selName && bs.length) { selName = bs[0].name; renderList(); loadDetail(selName); }
  }

  async function loadDetail(name, refresh = false) {
    pane.innerHTML = '';
    pane.append(h('div', { class: 'empty' }, h('div', { class: 'spinner' }), `Reading calibration data from ${name}…`));
    try {
      const d = await api.get(`/api/ibm/backends/${name}`, { refresh });
      detailCache[name] = d;
      if (selName === name) renderDetail(d);
    } catch (e) {
      pane.innerHTML = '';
      pane.append(h('div', { class: 'empty danger' }, e.message));
    }
  }

  function renderDetail(d) {
    pane.innerHTML = '';
    const m = d.medians;
    const stat = (v, l) => h('div', { class: 'card stat' }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l));
    pane.append(
      h('div', { class: 'row', style: { marginBottom: '12px' } },
        h('div', { class: 'grow' }, h('h2', { class: 'title' }, d.name), h('div', { class: 'dim' }, `IBM ${d.processor} processor · ${d.num_qubits} superconducting transmon qubits · last calibrated ${new Date(d.last_calibration).toLocaleString()}`)),
        btn('Use as default', { cls: 'sm', icon: 'star', onclick: async () => { await store.saveSettings({ default_backend: d.name }); toast('Default backend', `${d.name} is now the default for new runs.`, 'success', { record: false }); } }),
        btn('Open Composer', { cls: 'sm primary', icon: 'play', onclick: () => wm.open('composer') })),
      h('div', { class: 'grid3', style: { gridTemplateColumns: 'repeat(6, 1fr)', marginBottom: '12px' } },
        stat(h('span', { class: d.operational ? 'ok' : 'danger' }, d.operational ? 'Online' : 'Offline'), d.status_msg || 'status'),
        stat(d.pending_jobs ?? '?', 'jobs in queue'),
        stat(fmt.us(m.T1), 'median T1'),
        stat(fmt.us(m.T2), 'median T2'),
        stat(fmt.pct(m.readout_error), 'median readout error'),
        stat(fmt.pct(m.twoq_error, 3), `median ${(d.twoq_gate || '2q').toUpperCase()} error`)));
    const seg = h('div', { class: 'seg' });
    for (const [k, v] of Object.entries(METRICS)) {
      const b = h('button', { class: k === metric ? 'on' : '' }, v.label);
      b.addEventListener('click', () => { metric = k; renderDetail(d); });
      seg.append(b);
    }
    const mapCard = h('div', { class: 'card' });
    mapCard.append(h('div', { class: 'row wrap', style: { marginBottom: '10px' } }, h('h3', { class: 'grow', style: { margin: 0 } }, 'Qubit topology & calibration'), seg));
    mapCard.append(drawMap(d));
    pane.append(mapCard);
    pane.append(h('div', { class: 'grid2', style: { marginTop: '12px' } },
      h('div', { class: 'card' }, h('h3', null, 'Device'), h('div', { class: 'kv' },
        h('span', null, 'Basis gates'), h('span', { class: 'mono' }, d.basis_gates.join(', ')),
        h('span', null, 'Couplers'), h('span', null, `${d.edges.length} (${d.twoq_gate || '-'} native two-qubit gate)`),
        h('span', null, 'Max shots'), h('span', null, d.max_shots?.toLocaleString() ?? '-'),
        h('span', null, 'Max circuits / job'), h('span', null, d.max_experiments ?? '-'),
        h('span', null, 'Median √X error'), h('span', null, fmt.pct(m.sx_error, 3)))),
      h('div', { class: 'card' }, h('h3', null, 'Best qubits right now'), bestQubits(d))));
  }

  function bestQubits(d) {
    const scored = d.qubits.filter(q => typeof q.readout_error === 'number' && typeof q.T1 === 'number')
      .map(q => ({ ...q, score: (q.T1 * 1e6) * (1 - q.readout_error) * (1 - (q.sx_error || 0) * 10) }))
      .sort((a, b) => b.score - a.score).slice(0, 6);
    const t = h('table', { class: 'grid' }, h('thead', null, h('tr', null, ...['Qubit', 'T1', 'T2', 'Readout err', '√X err'].map(x => h('th', null, x)))));
    const tb = h('tbody');
    for (const q of scored) tb.append(h('tr', null, h('td', { class: 'mono' }, `Q${q.q}`), h('td', null, fmt.us(q.T1)), h('td', null, fmt.us(q.T2)), h('td', null, fmt.pct(q.readout_error)), h('td', null, fmt.pct(q.sx_error, 3))));
    t.append(tb);
    return t;
  }

  function drawMap(d) {
    const xs = d.coords.map(c => c[0]), ys = d.coords.map(c => c[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const S = 30, pad = 24;
    const W = (maxX - minX) * S + pad * 2, H = (maxY - minY) * S + pad * 2;
    const P = (q) => [pad + (d.coords[q][0] - minX) * S, pad + (d.coords[q][1] - minY) * S];
    const vals = d.qubits.map(q => q[metric]).filter(v => typeof v === 'number' && v > 0);
    const sorted = vals.slice().sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.05)] ?? 0, hi = sorted[Math.floor(sorted.length * 0.95)] ?? 1;
    const good = METRICS[metric].good;
    const norm = (v) => { if (typeof v !== 'number') return null; const t = (v - lo) / ((hi - lo) || 1); return good === 'high' ? t : 1 - t; };
    const eErr = d.edge_props.map(e => e.error).filter(x => x < 1).sort((a, b) => a - b);
    const elo = eErr[Math.floor(eErr.length * 0.05)] ?? 0, ehi = eErr[Math.floor(eErr.length * 0.95)] ?? 0.05;
    const edgeMap = new Map(d.edge_props.map(e => [e.q.join('-'), e]));
    const s = svg('svg', { class: 'dev-map', viewBox: `0 0 ${W} ${H}`, style: `max-height:${Math.min(560, H)}px` });
    for (const [a, b] of d.edges) {
      const e = edgeMap.get(`${a}-${b}`);
      const t = e && e.error < 1 ? 1 - (e.error - elo) / ((ehi - elo) || 1) : 0;
      const [x1, y1] = P(a), [x2, y2] = P(b);
      const ln = svg('line', { class: 'ed', x1, y1, x2, y2, stroke: e ? colorScale(t) : '#555', 'stroke-width': 4.5, 'stroke-opacity': 0.75 });
      ln.addEventListener('pointermove', (ev) => tip(ev.clientX, ev.clientY, `<b>Q${a} – Q${b}</b><br>${(e?.gate || '').toUpperCase()} error ${e ? fmt.pct(e.error, 3) : 'n/a'}${e?.length ? `<br>duration ${e.length} ns` : ''}`));
      ln.addEventListener('pointerleave', hideTip);
      s.append(ln);
    }
    d.qubits.forEach((q, i) => {
      const [x, y] = P(i);
      const t = norm(q[metric]);
      const c = svg('circle', { class: 'qn', cx: x, cy: y, r: 9.5, fill: t === null ? '#64748b' : colorScale(t) });
      c.addEventListener('pointermove', (ev) => tip(ev.clientX, ev.clientY, `<b>Qubit ${i}</b><br>T1 ${fmt.us(q.T1)} · T2 ${fmt.us(q.T2)}<br>readout error ${fmt.pct(q.readout_error)}<br>√X error ${fmt.pct(q.sx_error, 3)}${q.prob_meas1_prep0 != null ? `<br>P(1|0) ${fmt.pct(q.prob_meas1_prep0)} · P(0|1) ${fmt.pct(q.prob_meas0_prep1)}` : ''}`));
      c.addEventListener('pointerleave', hideTip);
      s.append(c);
      if (d.num_qubits <= 160) s.append(svg('text', { x, y: y + 3, 'text-anchor': 'middle', 'font-size': 7.5, fill: '#0b1020', 'pointer-events': 'none', 'font-weight': 700 }, i));
    });
    const legend = h('div', { class: 'row', style: { marginTop: '8px', fontSize: '12px', gap: '10px' } },
      h('span', { class: 'dim' }, `${METRICS[metric].label}:`),
      h('span', null, good === 'high' ? METRICS[metric].fmt(lo) : METRICS[metric].fmt(hi)),
      h('div', { class: 'legend-bar', style: { background: `linear-gradient(90deg, ${colorScale(0)}, ${colorScale(0.33)}, ${colorScale(0.66)}, ${colorScale(1)})` } }),
      h('span', null, good === 'high' ? METRICS[metric].fmt(hi) : METRICS[metric].fmt(lo)),
      h('span', { class: 'faint' }, '· couplers coloured by two-qubit gate error · hover for details'));
    return h('div', null, s, legend);
  }

  const offs = [store.sub('backends', renderList, false), store.sub('ibm', renderList, false)];
  win.on('close', () => { offs.forEach(f => f()); hideTip(); });
  renderList();
  store.refreshBackends(true);
  if (args?.[0]) loadDetail(selName);
  else if (!(store.get('backends') || []).length) pane.append(emptyState('chip', 'Waiting for IBM Quantum backends…'));
  return { handleArgs(a) { if (a[0]) { selName = a[0]; renderList(); loadDetail(a[0]); } } };
}
