// Job Monitor: all simulator / emulator / QPU jobs, live status, results.
import { api, bus, FINAL, store } from '../api.js';
import { wm } from '../wm.js';
import { backendSelect, btn, confirmBox, copyText, downloadText, emptyState, errToast, fileDialog, fmt, h, histogram, pill, submitJob, toast } from '../ui.js';

const STAGES = ['QUEUED', 'TRANSPILING', 'RUNNING', 'DONE'];

export default function jobsApp(win, args) {
  let sel = args?.[0] || null;
  let view = 'local';
  let filter = 'all';
  let remote = null;
  const tabs = h('div', { class: 'tabs' });
  const summary = h('div', { class: 'row wrap', style: { gap: '18px', padding: '12px 16px', borderBottom: '1px solid var(--border)' } });
  const listPane = h('div', { class: 'pane', style: { flex: '1.25' } });
  const detail = h('div', { class: 'pane pad', style: { flex: '1', borderLeft: '1px solid var(--border)', minWidth: '360px' } });
  win.body.append(tabs, summary, h('div', { class: 'split' }, listPane, detail));

  const renderTabs = () => {
    tabs.innerHTML = '';
    for (const [id, label] of [['local', 'QuantumOS jobs'], ['remote', 'IBM Quantum cloud']]) {
      const t = h('div', { class: 'tab' + (view === id ? ' on' : '') }, label);
      t.addEventListener('click', () => { view = id; renderTabs(); renderList(); });
      tabs.append(t);
    }
    tabs.append(h('span', { class: 'spacer' }),
      h('div', { class: 'row', style: { padding: '4px 0' } },
        h('select', { class: 'input', style: { height: '28px' }, onchange: (e) => { filter = e.target.value; renderList(); } },
          ...[['all', 'All jobs'], ['active', 'Active'], ['qpu', 'Real QPU'], ['simulator', 'Simulator'], ['noisy', 'Emulator'], ['ERROR', 'Failed']].map(([v, l]) => h('option', { value: v, selected: v === filter }, l))),
        btn('', { icon: 'refresh', cls: 'sm', title: 'Refresh', onclick: () => { store.refreshJobs(); store.refreshUsage(true); if (view === 'remote') loadRemote(true); } })));
  };

  const renderSummary = () => {
    const js = store.get('jobs') || [];
    const u = store.get('usage');
    const active = js.filter(j => !FINAL.has(j.status)).length;
    const qpuDone = js.filter(j => j.kind === 'qpu' && j.status === 'DONE');
    const used = qpuDone.reduce((a, j) => a + (j.usage_seconds || 0), 0);
    summary.innerHTML = '';
    const stat = (v, l) => h('div', { class: 'stat' }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l));
    summary.append(stat(js.length, 'jobs total'), stat(active, 'active now'), stat(qpuDone.length, 'completed on real QPUs'),
      stat(`${used.toFixed(1)} s`, 'QPU time used by QuantumOS'),
      u ? stat(`${Math.round(u.usage_remaining_seconds ?? 0)} s`, `QPU time left (of ${u.usage_limit_seconds} s)`) : stat('—', 'IBM usage unavailable'));
  };

  function filtered() {
    let js = store.get('jobs') || [];
    if (filter === 'active') js = js.filter(j => !FINAL.has(j.status));
    else if (['qpu', 'simulator', 'noisy'].includes(filter)) js = js.filter(j => j.kind === filter);
    else if (filter === 'ERROR') js = js.filter(j => j.status === 'ERROR');
    return js;
  }

  function renderList() {
    listPane.innerHTML = '';
    if (view === 'remote') return renderRemote();
    const js = filtered();
    if (!js.length) { listPane.append(emptyState('chart', 'No jobs yet.', btn('Open Quantum Composer', { cls: 'primary', onclick: () => wm.open('composer') }))); return; }
    const tbody = h('tbody');
    for (const j of js) {
      const tr = h('tr', { class: j.id === sel ? 'sel' : '' },
        h('td', null, h('div', { style: { fontWeight: 600 } }, j.name), h('div', { class: 'faint mono', style: { fontSize: '11px' } }, j.id)),
        h('td', null, h('div', null, j.backend_name), h('span', { class: 'tag' + (j.kind === 'qpu' ? ' qpu' : '') }, j.kind === 'qpu' ? 'real QPU' : j.kind === 'noisy' ? 'emulator' : 'simulator')),
        h('td', null, pill(j.status), j.queue_position ? h('div', { class: 'faint', style: { fontSize: '11px' } }, `#${j.queue_position} in queue`) : null),
        h('td', null, j.shots ?? '-'),
        h('td', null, j.num_qubits ?? '-'),
        h('td', { title: new Date(j.created * 1000).toLocaleString() }, fmt.ago(j.created)));
      tr.addEventListener('click', () => { sel = j.id; renderList(); renderDetail(); });
      tr.addEventListener('dblclick', () => openResultWindow(j.id));
      tbody.append(tr);
    }
    listPane.append(h('table', { class: 'grid' }, h('thead', null, h('tr', null, ...['Job', 'Backend', 'Status', 'Shots', 'Qubits', 'Created'].map(x => h('th', null, x)))), tbody));
  }

  async function loadRemote(force) {
    if (remote && !force) return;
    if (store.get('ibm').state !== 'connected') { remote = { error: 'IBM Quantum not connected.' }; renderList(); return; }
    remote = { loading: true }; renderList();
    try { remote = { items: await api.get('/api/ibm/jobs', { limit: 50 }) }; } catch (e) { remote = { error: e.message }; }
    renderList();
  }
  function renderRemote() {
    if (!remote) { loadRemote(); return; }
    if (remote.loading) { listPane.append(h('div', { class: 'empty' }, h('div', { class: 'spinner' }), 'Loading jobs from IBM Quantum…')); return; }
    if (remote.error) { listPane.append(h('div', { class: 'empty danger' }, remote.error)); return; }
    if (!remote.items.length) { listPane.append(emptyState('cloud', 'No jobs in your IBM Quantum account yet.')); return; }
    const known = new Set((store.get('jobs') || []).map(j => j.ibm_job_id).filter(Boolean));
    const tbody = h('tbody');
    for (const r of remote.items) {
      const local = (store.get('jobs') || []).find(j => j.ibm_job_id === r.id);
      tbody.append(h('tr', null,
        h('td', { class: 'mono', style: { fontSize: '12px' } }, r.id),
        h('td', null, r.backend || '-'),
        h('td', null, pill(r.status)),
        h('td', null, r.created ? new Date(r.created).toLocaleString() : '-'),
        h('td', null, (r.tags || []).includes('QuantumOS') ? h('span', { class: 'tag qpu' }, 'QuantumOS') : h('span', { class: 'tag' }, r.primitive || 'external')),
        h('td', null, known.has(r.id)
          ? btn('Open', { cls: 'sm', onclick: () => { sel = local.id; view = 'local'; renderTabs(); renderList(); renderDetail(); } })
          : btn('Import', { cls: 'sm', icon: 'download', onclick: async () => { try { const j = await api.post(`/api/ibm/jobs/${r.id}/import`); store.upsertJob(j); toast('Imported', `IBM job ${r.id} added to QuantumOS`, 'success', { record: false }); renderList(); } catch (e) { errToast(e); } } }))));
    }
    listPane.append(h('table', { class: 'grid' }, h('thead', null, h('tr', null, ...['IBM job id', 'Backend', 'Status', 'Created', 'Source', ''].map(x => h('th', null, x)))), tbody));
  }

  let detailToken = 0;
  async function renderDetail() {
    const my = ++detailToken;
    detail.innerHTML = '';
    if (!sel) { detail.append(emptyState('info', 'Select a job to see its details and results.')); return; }
    let j;
    try { j = await api.job(sel); } catch (e) { detail.append(h('div', { class: 'danger' }, e.message)); return; }
    if (my !== detailToken) return;
    detail.append(jobDetail(j, { onChange: () => { renderList(); renderDetail(); } }));
  }

  function openResultWindow(id) { wm.open('jobs', [id]); }

  const offs = [
    store.sub('jobs', () => { renderSummary(); if (view === 'local') renderList(); }, false),
    store.sub('usage', renderSummary, false),
    bus.on('job', (e) => { if (e.job.id === sel) renderDetail(); }),
  ];
  win.on('close', () => offs.forEach(f => f()));
  renderTabs(); renderSummary(); renderList(); renderDetail();
  store.refreshJobs(); store.refreshUsage();
  return { handleArgs(a) { if (a[0]) { sel = a[0]; view = 'local'; renderTabs(); renderList(); renderDetail(); } } };
}

export function jobDetail(j, { onChange } = {}) {
  const box = h('div', { class: 'col', style: { gap: '14px' } });
  const stageIdx = j.status === 'DONE' ? 3 : j.status === 'RUNNING' ? 2 : ['TRANSPILING', 'VALIDATING'].includes(j.status) ? 1 : 0;
  const failed = j.status === 'ERROR' || j.status === 'CANCELLED';
  const tl = h('div', { class: 'timeline' });
  STAGES.forEach((s, i) => {
    let cls = i < stageIdx || j.status === 'DONE' ? 'done' : i === stageIdx ? (failed ? 'fail' : 'cur') : '';
    if (failed && i === stageIdx) cls = 'fail';
    tl.append(h('div', { class: 'st ' + cls }, h('i'), s === 'TRANSPILING' ? 'Compile' : s[0] + s.slice(1).toLowerCase()));
  });
  box.append(h('div', { class: 'row' }, h('h2', { class: 'title grow' }, j.name), pill(j.status)), tl);
  if (j.error) box.append(h('div', { class: 'card', style: { borderColor: 'var(--danger)' } }, h('div', { class: 'danger' }, j.error)));
  const kv = h('div', { class: 'kv' },
    h('span', null, 'Backend'), h('span', null, j.backend_name, ' ', h('span', { class: 'tag' + (j.kind === 'qpu' ? ' qpu' : '') }, j.kind === 'qpu' ? 'real quantum hardware' : j.kind)),
    h('span', null, 'Job id'), h('span', { class: 'mono' }, j.id),
    j.ibm_job_id ? h('span', null, 'IBM job id') : null, j.ibm_job_id ? h('span', { class: 'mono', style: { cursor: 'copy' }, onclick: () => copyText(j.ibm_job_id), title: 'Copy' }, j.ibm_job_id) : null,
    h('span', null, 'Shots'), h('span', null, j.shots ?? '-'),
    h('span', null, 'Circuit'), h('span', null, `${j.num_qubits ?? '?'} qubits · depth ${j.depth ?? '?'}${j.num_circuits > 1 ? ` · ${j.num_circuits} circuits` : ''}${j.auto_measured ? ' · auto-measured' : ''}`),
    j.transpiled ? h('span', null, 'Compiled (ISA)') : null,
    j.transpiled ? h('span', null, `depth ${j.transpiled.depth} · ${j.transpiled.two_qubit_gates} two-qubit gates · physical qubits ${(j.transpiled.physical_qubits || []).slice(0, 12).join(', ')}${(j.transpiled.physical_qubits || []).length > 12 ? '…' : ''}`) : null,
    j.queue_position ? h('span', null, 'Queue position') : null, j.queue_position ? h('span', null, j.queue_position) : null,
    h('span', null, 'Created'), h('span', null, new Date(j.created * 1000).toLocaleString()),
    j.finished ? h('span', null, 'Finished') : null, j.finished ? h('span', null, `${new Date(j.finished * 1000).toLocaleString()} (${fmt.dur(j.finished - j.created)} total)`) : null,
    j.usage_seconds != null ? h('span', null, 'QPU time') : null, j.usage_seconds != null ? h('span', null, `${j.usage_seconds} s`) : null,
    h('span', null, 'Source'), h('span', null, j.source));
  box.append(kv);
  const actions = h('div', { class: 'row wrap' });
  if (!FINAL.has(j.status)) actions.append(btn('Cancel job', { icon: 'stop', cls: 'sm', onclick: async () => { try { await api.post(`/api/jobs/${j.id}/cancel`); onChange && onChange(); } catch (e) { errToast(e); } } }));
  if (j.qasm?.length) {
    actions.append(btn('Open in Composer', { icon: 'open', cls: 'sm', onclick: async () => {
      const p = `/Circuits/${j.name.replace(/[^\w\- ]+/g, '') || 'job'}-${j.id.slice(0, 5)}.qasm`;
      try { await api.fs.write(p, j.qasm[0]); wm.open('composer', [p]); } catch (e) { errToast(e); }
    } }));
    const bsel = backendSelect(j.backend, { width: '160px' });
    bsel.style.height = '26px';
    actions.append(h('span', { class: 'row', style: { gap: '4px' } }, bsel, btn('Re-run', { icon: 'play', cls: 'sm', onclick: async () => {
      const nj = await submitJob({ circuits: j.qasm, backend: bsel.value, shots: j.shots || 1024, name: j.name, source: 'jobs', memory: j.memory });
      if (nj) wm.open('jobs', [nj.id]);
    } })));
  }
  if (j.results) {
    actions.append(btn('Save results', { icon: 'save', cls: 'sm', onclick: async () => {
      const p = await fileDialog({ mode: 'save', start: '/Results', name: `${j.name.replace(/[^\w\- ]+/g, '') || 'job'}-${j.id.slice(0, 6)}.json`, exts: ['json'] });
      if (!p) return;
      const payload = { job: j.id, ibm_job_id: j.ibm_job_id, name: j.name, backend: j.backend_name, shots: j.shots, created: j.created, finished: j.finished, results: j.results.map(r => ({ counts: r.counts })), qasm: j.qasm };
      try { await api.fs.write(p, JSON.stringify(payload, null, 2)); toast('Results saved', p, 'success', { record: false }); } catch (e) { errToast(e); }
    } }), btn('CSV', { icon: 'download', cls: 'sm', onclick: () => downloadText(`${j.id}.csv`, 'bitstring,count\n' + Object.entries(j.results[0].counts).map(([k, v]) => `${k},${v}`).join('\n'), 'text/csv') }));
  }
  if (FINAL.has(j.status)) actions.append(btn('Delete', { icon: 'trash', cls: 'sm', onclick: async () => { if (await confirmBox('Delete job', 'Remove this job from QuantumOS history? (It stays in your IBM account.)', 'Delete', true)) { await api.del(`/api/jobs/${j.id}`); onChange && onChange(); } } }));
  box.append(actions);
  if (j.results) {
    j.results.forEach((r, i) => {
      const card = h('div', { class: 'card' }, h('h3', null, j.results.length > 1 ? `Circuit ${i} results` : 'Measurement results'), histogram(r.counts, { height: 220 }));
      const top = Object.entries(r.counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
      card.append(h('div', { class: 'row wrap', style: { marginTop: '8px', gap: '6px' } }, h('span', { class: 'dim' }, 'Top outcomes:'), ...top.map(([k, v]) => h('span', { class: 'tag mono' }, `|${k}⟩ ${(100 * v / r.shots).toFixed(1)}%`))));
      if (r.memory) card.append(h('div', { class: 'faint', style: { fontSize: '11.5px', marginTop: '6px' } }, `${r.memory.length} per-shot bitstrings stored`));
      box.append(card);
    });
  } else if (!FINAL.has(j.status)) {
    box.append(h('div', { class: 'card row' }, h('div', { class: 'spinner sm' }), h('span', { class: 'dim' }, j.kind === 'qpu' ? 'Waiting for the quantum processor. Results appear here automatically.' : 'Running…')));
  }
  if (j.qasm?.length) {
    box.append(h('details', null, h('summary', { class: 'dim', style: { cursor: 'default' } }, 'Submitted OpenQASM'), h('pre', { class: 'code', style: { marginTop: '8px', maxHeight: '300px' } }, j.qasm[0])));
  }
  return box;
}
