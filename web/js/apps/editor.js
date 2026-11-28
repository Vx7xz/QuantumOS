// QASM Studio: OpenQASM editor with highlighting, validation, diagrams and execution. Plain-text mode for other files.
import { api, store, waitJob } from '../api.js';
import { wm } from '../wm.js';
import { backendSelect, btn, confirmBox, errToast, esc, fileDialog, h, histogram, pill, submitJob, toast } from '../ui.js';

const KW = /\b(OPENQASM|include|qreg|creg|qubit|bit|gate|measure|reset|barrier|if|else|for|while|in|let|def|return|opaque|input|output|const|ctrl|inv|pow)\b/;
const GATES = /\b(h|x|y|z|s|sdg|t|tdg|sx|sxdg|rx|ry|rz|p|u|u1|u2|u3|cx|cy|cz|ch|cp|crx|cry|crz|cu|cu1|cu3|swap|ccx|cswap|rxx|rzz|id|c3x|c4x|rccx|U|CX)\b/;

function highlightQasm(src) {
  return src.split('\n').map(line => {
    const ci = line.indexOf('//');
    const code = ci >= 0 ? line.slice(0, ci) : line;
    const com = ci >= 0 ? `<span class="tk-com">${esc(line.slice(ci))}</span>` : '';
    const parts = code.split(/("[^"]*"|\b\d+\.?\d*(?:e-?\d+)?\b|\bpi\b|[A-Za-z_][A-Za-z0-9_]*|->|[\[\](){};,])/);
    return parts.map(p => {
      if (!p) return '';
      if (/^"/.test(p)) return `<span class="tk-str">${esc(p)}</span>`;
      if (/^\d/.test(p) || p === 'pi') return `<span class="tk-num">${esc(p)}</span>`;
      if (KW.test(p) && new RegExp(`^${KW.source}$`).test(p)) return `<span class="tk-kw">${esc(p)}</span>`;
      if (new RegExp(`^${GATES.source}$`).test(p)) return `<span class="tk-gate">${esc(p)}</span>`;
      if (p === '->') return `<span class="tk-op">${esc(p)}</span>`;
      if (/^[A-Za-z_]/.test(p)) return `<span class="tk-reg">${esc(p)}</span>`;
      return esc(p);
    }).join('') + com;
  }).join('\n');
}

const NEW_QASM = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n\nqreg q[2];\ncreg c[2];\n\nh q[0];\ncx q[0],q[1];\nmeasure q -> c;\n';

export default function editor(win, args) {
  const st = { path: null, dirty: false, mode: 'qasm', errLine: null, lastJob: null };
  const backendSel = backendSelect(store.get('settings').default_backend, { width: '170px' });
  const shotsIn = h('input', { class: 'input', type: 'number', min: 1, max: 100000, value: store.get('settings').default_shots || 1024, style: { width: '80px' } });
  const qasmTools = h('div', { class: 'row', style: { gap: '4px' } },
    h('div', { class: 'sep' }),
    btn('Validate', { icon: 'check', cls: 'ghost', onclick: () => analyze(true) }),
    btn('Diagram', { icon: 'atom', cls: 'ghost', onclick: () => analyze(false) }),
    btn('Composer', { icon: 'open', cls: 'ghost', title: 'Open in Quantum Composer', onclick: () => toComposer() }),
    h('div', { class: 'sep' }), backendSel, shotsIn,
    btn('Run', { icon: 'play', cls: 'primary', onclick: () => run() }));
  const pyTools = h('div', { class: 'row hidden' }, h('div', { class: 'sep' }), btn('Run in Qiskit Lab', { icon: 'play', cls: 'primary', onclick: () => wm.open('lab', [st.path]) }));
  const tb = h('div', { class: 'toolbar' },
    btn('', { icon: 'file', title: 'New', onclick: () => newDoc() }),
    btn('', { icon: 'open', title: 'Open (Ctrl+O)', onclick: () => openDlg() }),
    btn('', { icon: 'save', title: 'Save (Ctrl+S)', onclick: () => save() }),
    btn('Save as', { cls: 'ghost', onclick: () => save(true) }),
    qasmTools, pyTools);
  const gutter = h('div', { class: 'ed-gutter' });
  const pre = h('pre', { 'aria-hidden': 'true' });
  const ta = h('textarea', { spellcheck: 'false', wrap: 'off' });
  const wrapEl = h('div', { class: 'ed-wrap' }, gutter, h('div', { class: 'ed-area' }, pre, ta));
  const outTabs = h('div', { class: 'tabs' });
  const outBody = h('div', { class: 'bp', style: { flex: 1, overflow: 'auto', padding: '10px 14px' } });
  const out = h('div', { class: 'ed-out' }, outTabs, outBody);
  const status = h('div', { class: 'statusbar' });
  win.body.append(tb, wrapEl, out, status);
  let outTab = 'output';

  const setOutTabs = () => {
    outTabs.innerHTML = '';
    for (const [id, l] of [['output', 'Output'], ['diagram', 'Circuit diagram'], ['result', 'Results']]) {
      const t = h('div', { class: 'tab' + (outTab === id ? ' on' : '') }, l);
      t.addEventListener('click', () => { outTab = id; setOutTabs(); renderOut(); });
      outTabs.append(t);
    }
  };
  const outState = { output: h('div', { class: 'dim' }, 'Validate or run your program to see output here.'), diagram: null, result: null };
  const renderOut = () => { outBody.innerHTML = ''; const el = outState[outTab]; outBody.append(el || h('div', { class: 'faint' }, outTab === 'diagram' ? 'Press Diagram to draw the circuit.' : 'No results yet.')); };

  function sync() {
    const v = ta.value;
    if (st.mode === 'qasm') pre.innerHTML = highlightQasm(v) + '\n';
    else pre.textContent = '';
    ta.classList.toggle('plain', st.mode !== 'qasm');
    const n = v.split('\n').length;
    gutter.innerHTML = Array.from({ length: n }, (_, i) => i + 1 === st.errLine ? `<span class="err">${i + 1}</span>` : String(i + 1)).join('\n');
    pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; gutter.scrollTop = ta.scrollTop;
    const pos = ta.selectionStart;
    const before = v.slice(0, pos).split('\n');
    status.innerHTML = '';
    status.append(h('span', null, `Ln ${before.length}, Col ${before[before.length - 1].length + 1}`), h('span', null, st.mode === 'qasm' ? 'OpenQASM' : st.mode === 'py' ? 'Python' : 'Plain text'),
      h('span', null, 'UTF-8'), h('span', { class: 'spacer' }), h('span', null, st.path || 'untitled'));
  }
  const title = () => win.setTitle(`${st.path ? st.path.split('/').pop() : 'untitled'}${st.dirty ? ' •' : ''} — ${st.mode === 'qasm' ? 'QASM Studio' : 'Notepad'}`);
  ta.addEventListener('input', () => { st.dirty = true; st.errLine = null; sync(); title(); });
  ta.addEventListener('scroll', () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; gutter.scrollTop = ta.scrollTop; });
  ta.addEventListener('keyup', sync);
  ta.addEventListener('click', sync);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '    '); }
    if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); save(e.shiftKey); }
    if (e.ctrlKey && e.key.toLowerCase() === 'o') { e.preventDefault(); openDlg(); }
    if (e.ctrlKey && e.key === 'Enter' && st.mode === 'qasm') { e.preventDefault(); run(); }
    if (e.key === 'Enter' && !e.ctrlKey) {
      const v = ta.value, pos = ta.selectionStart;
      const line = v.slice(v.lastIndexOf('\n', pos - 1) + 1, pos);
      const ind = line.match(/^\s*/)[0];
      if (ind) { e.preventDefault(); document.execCommand('insertText', false, '\n' + ind); }
    }
  });

  function setMode(path) {
    const ext = (path || '.qasm').split('.').pop().toLowerCase();
    st.mode = ext === 'qasm' ? 'qasm' : ext === 'py' ? 'py' : 'text';
    qasmTools.classList.toggle('hidden', st.mode !== 'qasm');
    pyTools.classList.toggle('hidden', st.mode !== 'py');
    out.classList.toggle('hidden', st.mode !== 'qasm');
  }

  async function load(path) {
    try {
      const text = await api.fs.read(path);
      st.path = path; setMode(path);
      ta.value = text; st.dirty = false; st.errLine = null;
      sync(); title();
    } catch (e) { errToast(e, 'Could not open file'); }
  }
  async function newDoc() {
    if (st.dirty && !(await confirmBox('New file', 'Discard unsaved changes?', 'Discard', true))) return;
    st.path = null; setMode('.qasm'); ta.value = NEW_QASM; st.dirty = false; sync(); title();
  }
  async function openDlg() {
    const p = await fileDialog({ mode: 'open', start: st.path ? st.path.replace(/\/[^/]+$/, '') || '/' : '/Circuits' });
    if (p) load(p);
  }
  async function save(as = false) {
    let p = st.path;
    if (!p || as) {
      p = await fileDialog({ mode: 'save', start: '/Circuits', name: st.path ? st.path.split('/').pop() : 'circuit.qasm' });
      if (!p) return;
    }
    try {
      await api.fs.write(p, ta.value);
      st.path = p; st.dirty = false; setMode(p); sync(); title();
      toast('Saved', p, 'success', { record: false, timeout: 1800 });
    } catch (e) { errToast(e, 'Save failed'); }
  }

  async function analyze(validateOnly) {
    try {
      const r = await api.post('/api/circuit/analyze', { qasm: ta.value });
      st.errLine = null; sync();
      outState.output = h('div', { class: 'col' },
        h('div', { class: 'ok row' }, '✓ Valid program'),
        h('div', { class: 'kv' }, h('span', null, 'Qubits / clbits'), h('span', null, `${r.num_qubits} / ${r.num_clbits}`), h('span', null, 'Depth'), h('span', null, r.depth),
          h('span', null, 'Operations'), h('span', { class: 'mono' }, Object.entries(r.ops).map(([k, v]) => `${k}:${v}`).join('  ')), h('span', null, 'Two-qubit gates'), h('span', null, r.two_qubit_gates),
          h('span', null, 'Measurements'), h('span', null, r.has_measurements ? 'yes' : 'none (all qubits are measured automatically on run)')),
        r.statevector ? h('details', null, h('summary', { class: 'dim' }, 'Final statevector (before measurement)'), h('pre', { class: 'code' }, r.statevector.amplitudes.slice(0, 64).map(a => `|${a.state}⟩  ${a.re.toFixed(4)} ${a.im < 0 ? '-' : '+'} ${Math.abs(a.im).toFixed(4)}i   p=${a.p.toFixed(4)}`).join('\n'))) : null,
        h('details', null, h('summary', { class: 'dim' }, 'Export as OpenQASM 3'), h('pre', { class: 'code' }, r.qasm3)));
      outState.diagram = h('pre', { class: 'code' }, r.drawing);
      outTab = validateOnly ? 'output' : 'diagram';
    } catch (e) {
      st.errLine = e.data?.line || null; sync();
      outState.output = h('div', { class: 'danger mono', style: { whiteSpace: 'pre-wrap' } }, `✗ ${e.message}${e.data?.line ? `\n  (line ${e.data.line})` : ''}`);
      outTab = 'output';
    }
    setOutTabs(); renderOut();
  }

  async function run() {
    const backend = backendSel.value;
    const shots = +shotsIn.value || 1024;
    const name = st.path ? st.path.split('/').pop().replace(/\.qasm$/, '') : 'qasm-studio';
    const job = await submitJob({ qasm: ta.value, backend, shots, name, source: 'editor' });
    if (!job) return;
    outTab = 'result'; setOutTabs();
    const holder = h('div', { class: 'col' });
    outState.result = holder;
    const draw = (j) => {
      holder.innerHTML = '';
      holder.append(h('div', { class: 'row' }, h('b', null, j.name), pill(j.status), h('span', { class: 'dim' }, j.backend_name), j.queue_position ? h('span', { class: 'dim' }, `queue #${j.queue_position}`) : null,
        h('span', { class: 'spacer' }), btn('Open in Job Monitor', { cls: 'sm', onclick: () => wm.open('jobs', [j.id]) })));
      if (j.error) holder.append(h('div', { class: 'danger' }, j.error));
      const counts = j.results?.[0]?.counts || j.counts;
      if (counts) holder.append(histogram(counts, { height: 150 }));
      else if (!j.error) holder.append(h('div', { class: 'row dim' }, h('div', { class: 'spinner sm' }), j.kind === 'qpu' ? 'Waiting for quantum hardware…' : 'Running…'));
    };
    draw(job); renderOut();
    waitJob(job.id, (j) => { draw(j); }).then((j) => { if (j) draw(j); });
  }

  async function toComposer() {
    if (st.dirty || !st.path) {
      const p = st.path || '/Circuits/untitled.qasm';
      try { await api.fs.write(p, ta.value); st.path = p; st.dirty = false; title(); } catch (e) { errToast(e); return; }
    }
    wm.open('composer', [st.path]);
  }

  setOutTabs(); renderOut();
  if (args?.[0]) load(args[0]);
  else { setMode('.qasm'); ta.value = NEW_QASM; sync(); title(); }
  win.on('close', () => backendSel._dispose && backendSel._dispose());
  setTimeout(() => ta.focus(), 60);
  return {
    async beforeClose() { if (st.dirty) return confirmBox('Unsaved changes', `Close without saving ${st.path || 'this file'}?`, 'Close', true); return true; },
  };
}
