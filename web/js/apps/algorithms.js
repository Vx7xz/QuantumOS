// Algorithm Lab: library of textbook quantum algorithms, runnable on simulator or QPU.
import { api, store, waitJob } from '../api.js';
import { wm } from '../wm.js';
import { backendSelect, btn, errToast, fileDialog, h, histogram, pill, submitJob, toast } from '../ui.js';

function interpret(id, params, counts) {
  if (!counts) return null;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const [best, n] = top[0];
  const pct = (x) => `${((100 * x) / total).toFixed(1)}%`;
  switch (id) {
    case 'bell': case 'ghz': {
      const good = top.filter(([k]) => /^0+$/.test(k) || /^1+$/.test(k)).reduce((a, [, v]) => a + v, 0);
      if (id === 'bell' && ['psi+', 'psi-'].includes(params.variant)) {
        const g2 = (counts['01'] || 0) + (counts['10'] || 0);
        return `Correlated outcomes (01/10): ${pct(g2)}. Ideal is 100%; the rest is hardware noise.`;
      }
      return `All-equal outcomes (${id === 'bell' ? '00/11' : '0…0 / 1…1'}): ${pct(good)} — the entangled-state fidelity proxy. Ideal is 100%.`;
    }
    case 'grover': return best === params.marked ? `Found the marked state |${best}⟩ with ${pct(n)} probability (random guessing: ${(100 / 2 ** best.length).toFixed(1)}%).` : `Most frequent: |${best}⟩ (${pct(n)}). Expected |${params.marked}⟩ — noise may have washed out the amplification.`;
    case 'bv': return best === params.secret ? `Recovered the secret ${best} in a single query (${pct(n)} of shots).` : `Most frequent ${best}; secret was ${params.secret}.`;
    case 'dj': return /^0+$/.test(best) ? `Measured all zeros (${pct(n)}): the oracle is CONSTANT.` : `Measured ${best} (${pct(n)}): the oracle is BALANCED.`;
    case 'qft': return params.roundtrip !== false ? `Round trip returned ${best} = ${parseInt(best, 2)} (${pct(n)}); input was ${params.input}.` : `QFT spreads |${params.input}⟩ over all states (phases are invisible to measurement).`;
    case 'qpe': { const nb = best.length; return `Measured ${best} → phase ≈ ${parseInt(best, 2)}/${2 ** nb} = ${(parseInt(best, 2) / 2 ** nb).toFixed(4)} (true ${params.phase}).`; }
    case 'teleport': return `Bob measured |0⟩ in ${pct(counts['0'] || 0)} of shots — the teleport fidelity estimate (ideal 100%).`;
    case 'superdense': return best === params.bits ? `Bob decoded “${best}” (${pct(n)}) from a single qubit.` : `Bob decoded “${best}” (${pct(n)}); Alice sent “${params.bits}”.`;
    case 'qrng': return `${Object.keys(counts).length} distinct outcomes from ${total} shots. Each bit came from a physical quantum measurement.`;
    default: return null;
  }
}

export default function algorithms(win, args) {
  let catalog = [];
  let cur = null;
  let params = {};
  let built = null;
  const list = h('div', { class: 'sidebar', style: { width: '260px' } });
  const pane = h('div', { class: 'pane pad' });
  win.body.append(h('div', { class: 'split' }, list, pane));
  const backendSel = backendSelect(store.get('settings').default_backend);
  const shotsIn = h('input', { class: 'input', type: 'number', value: store.get('settings').default_shots || 1024, min: 1, max: 100000, style: { width: '90px' } });

  function renderList() {
    list.innerHTML = '';
    const cats = [...new Set(catalog.map(a => a.category))];
    for (const c of cats) {
      list.append(h('div', { class: 'side-head' }, c));
      for (const a of catalog.filter(x => x.category === c)) {
        const it = h('div', { class: 'algo-item' + (cur?.id === a.id ? ' on' : '') }, h('div', { class: 'n' }, a.name), h('div', { class: 's' }, a.summary));
        it.addEventListener('click', () => select(a.id));
        list.append(it);
      }
    }
  }

  function select(id) {
    cur = catalog.find(a => a.id === id);
    if (!cur) return;
    params = Object.fromEntries(cur.params.map(p => [p.key, p.default]));
    renderList();
    renderPane();
    build();
  }

  const resultBox = h('div', { class: 'col' });
  const diagram = h('pre', { class: 'code', style: { maxHeight: '300px' } });

  function renderPane() {
    pane.innerHTML = '';
    const form = h('div', { class: 'row wrap', style: { gap: '14px', alignItems: 'flex-end' } });
    for (const p of cur.params) {
      let input;
      if (p.type === 'select') {
        input = h('select', { class: 'input' }, ...p.options.map(o => h('option', { value: o, selected: o === params[p.key] }, o)));
        input.addEventListener('change', () => { params[p.key] = input.value; build(); });
      } else if (p.type === 'bool') {
        input = h('input', { type: 'checkbox', checked: params[p.key] });
        input.addEventListener('change', () => { params[p.key] = input.checked; build(); });
      } else {
        input = h('input', { class: 'input', value: params[p.key], type: p.type === 'text' ? 'text' : 'number', step: p.type === 'float' ? 'any' : 1, min: p.min, max: p.max, style: { width: p.type === 'text' ? '140px' : '100px' } });
        input.addEventListener('change', () => { params[p.key] = p.type === 'text' ? input.value : p.type === 'float' ? parseFloat(input.value) : parseInt(input.value, 10); build(); });
      }
      form.append(h('label', { class: 'field' }, p.label, input));
    }
    pane.append(
      h('div', { class: 'row', style: { marginBottom: '6px' } }, h('h2', { class: 'title grow' }, cur.name), h('span', { class: 'tag' }, cur.category)),
      h('p', { class: 'dim', style: { margin: '0 0 12px', lineHeight: 1.55, maxWidth: '820px' } }, cur.explain),
      h('div', { class: 'card col', style: { marginBottom: '12px' } }, h('h3', { style: { margin: 0 } }, 'Parameters'), form,
        h('div', { class: 'faint', style: { fontSize: '12px' } }, 'Expected: ' + cur.expect)),
      h('div', { class: 'row wrap', style: { marginBottom: '12px' } }, backendSel, shotsIn,
        btn('Run', { icon: 'play', cls: 'primary', onclick: () => run() }),
        btn('Open in Composer', { icon: 'open', onclick: () => toComposer() }),
        btn('Save .qasm', { icon: 'save', onclick: () => saveQasm() })),
      h('div', { class: 'card', style: { marginBottom: '12px' } }, h('h3', null, 'Circuit'), diagram),
      h('div', { class: 'card' }, h('h3', null, 'Results'), resultBox));
    resultBox.innerHTML = '';
    resultBox.append(h('div', { class: 'faint' }, 'Run the algorithm to see measurement statistics and an interpretation.'));
  }

  async function build() {
    try {
      built = await api.post(`/api/algorithms/${cur.id}`, { params });
      diagram.textContent = built.drawing;
    } catch (e) { built = null; diagram.textContent = `Error: ${e.message}`; }
  }

  async function run() {
    if (!built) return;
    const runParams = { ...params };
    const job = await submitJob({ qasm: built.qasm, backend: backendSel.value, shots: +shotsIn.value || 1024, name: cur.name, source: 'algorithms', meta: { algorithm: cur.id, params: runParams } });
    if (!job) return;
    const algo = cur;
    const draw = (j) => {
      if (cur !== algo) return;
      resultBox.innerHTML = '';
      resultBox.append(h('div', { class: 'row' }, pill(j.status), h('span', { class: 'dim' }, j.backend_name), j.kind === 'qpu' ? h('span', { class: 'tag qpu' }, 'real QPU') : null,
        j.queue_position ? h('span', { class: 'dim' }, `queue #${j.queue_position}`) : null, h('span', { class: 'spacer' }), btn('Job details', { cls: 'sm', onclick: () => wm.open('jobs', [j.id]) })));
      if (j.error) { resultBox.append(h('div', { class: 'danger' }, j.error)); return; }
      const counts = j.results?.[0]?.counts || j.counts;
      if (!counts) { resultBox.append(h('div', { class: 'row dim' }, h('div', { class: 'spinner sm' }), j.kind === 'qpu' ? 'Waiting in the IBM Quantum queue…' : 'Running…')); return; }
      const msg = interpret(algo.id, runParams, counts);
      if (msg) resultBox.append(h('div', { class: 'card', style: { background: 'color-mix(in srgb, var(--accent) 12%, transparent)', borderColor: 'color-mix(in srgb, var(--accent) 40%, transparent)' } }, msg));
      resultBox.append(histogram(counts, { height: 220 }));
    };
    draw(job);
    waitJob(job.id, draw).then(j => j && draw(j));
  }

  async function toComposer() {
    if (!built) return;
    const p = `/Circuits/${cur.id}-${Date.now().toString(36)}.qasm`;
    try { await api.fs.write(p, built.qasm); wm.open('composer', [p]); } catch (e) { errToast(e); }
  }
  async function saveQasm() {
    if (!built) return;
    const p = await fileDialog({ mode: 'save', start: '/Circuits', name: `${cur.id}.qasm`, exts: ['qasm'] });
    if (!p) return;
    try { await api.fs.write(p, built.qasm); toast('Saved', p, 'success', { record: false }); } catch (e) { errToast(e); }
  }

  api.get('/api/algorithms').then((c) => { catalog = c; renderList(); select(args?.[0] && c.some(a => a.id === args[0]) ? args[0] : c[0].id); }).catch(errToast);
  win.on('close', () => backendSel._dispose && backendSel._dispose());
  return { handleArgs(a) { if (a[0]) select(a[0]); } };
}
