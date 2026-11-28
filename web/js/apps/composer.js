// Quantum Composer: drag-and-drop circuit builder with live statevector preview and QPU execution.
import { api, bus, FINAL, store, waitJob } from '../api.js';
import { renderBloch } from '../blochdraw.js';
import { simulate, stateLabel, MAX_PREVIEW_QUBITS } from '../qsim.js';
import {
  backendSelect, btn, confirmBox, contextMenu, copyText, dialog, errToast, fileDialog, fmt, g, h, histogram, isQpu,
  parseAngle, pill, submitJob, svg, toast,
} from '../ui.js';

const PI = Math.PI;
const GATES = {
  h: { label: 'H', color: '#e5484d', desc: 'Hadamard: creates an equal superposition.' },
  x: { label: 'X', color: '#3e63dd', desc: 'Pauli-X (NOT): flips |0⟩ ↔ |1⟩.' },
  y: { label: 'Y', color: '#3e63dd', desc: 'Pauli-Y: bit and phase flip.' },
  z: { label: 'Z', color: '#3e63dd', desc: 'Pauli-Z: phase flip of |1⟩.' },
  s: { label: 'S', color: '#12a594', desc: 'Phase gate √Z (π/2).' },
  sdg: { label: 'S†', color: '#12a594', desc: 'Inverse S (−π/2).' },
  t: { label: 'T', color: '#12a594', desc: 'T gate (π/4 phase).' },
  tdg: { label: 'T†', color: '#12a594', desc: 'Inverse T (−π/4).' },
  p: { label: 'P', color: '#12a594', params: ['λ'], def: [PI / 2], desc: 'Phase gate P(λ).' },
  rx: { label: 'Rx', color: '#8e4ec6', params: ['θ'], def: [PI / 2], desc: 'Rotation about the X axis.' },
  ry: { label: 'Ry', color: '#8e4ec6', params: ['θ'], def: [PI / 2], desc: 'Rotation about the Y axis.' },
  rz: { label: 'Rz', color: '#8e4ec6', params: ['θ'], def: [PI / 2], desc: 'Rotation about the Z axis.' },
  sx: { label: '√X', color: '#8e4ec6', desc: 'Square root of X (native on IBM hardware).' },
  sxdg: { label: '√X†', color: '#8e4ec6', desc: 'Inverse √X.' },
  u: { label: 'U', color: '#8e4ec6', params: ['θ', 'φ', 'λ'], def: [PI / 2, 0, PI], desc: 'General single-qubit rotation U(θ,φ,λ).' },
  cx: { label: '⊕', color: '#f76b15', nc: 1, desc: 'CNOT: flips target when control is |1⟩.' },
  cz: { label: 'CZ', color: '#f76b15', nc: 1, desc: 'Controlled-Z (native on IBM Heron).' },
  cy: { label: 'CY', color: '#f76b15', nc: 1, desc: 'Controlled-Y.' },
  ch: { label: 'CH', color: '#f76b15', nc: 1, desc: 'Controlled-Hadamard.' },
  cp: { label: 'CP', color: '#f76b15', nc: 1, params: ['λ'], def: [PI / 2], desc: 'Controlled phase.' },
  crz: { label: 'CRz', color: '#f76b15', nc: 1, params: ['θ'], def: [PI / 2], desc: 'Controlled Rz.' },
  swap: { label: '×', color: '#f76b15', nt: 2, desc: 'SWAP two qubits.' },
  ccx: { label: 'CCX', color: '#f76b15', nc: 2, desc: 'Toffoli: NOT when both controls are |1⟩.' },
  cswap: { label: 'CSW', color: '#f76b15', nc: 1, nt: 2, desc: 'Fredkin: controlled SWAP.' },
  measure: { label: 'M', color: '#64748b', desc: 'Measure qubit into a classical bit.' },
  reset: { label: '|0⟩', color: '#78716c', desc: 'Reset qubit to |0⟩.' },
  barrier: { label: '┊', color: '#475569', desc: 'Barrier: blocks optimisation across it.' },
  id: { label: 'I', color: '#475569', desc: 'Identity (idle).' },
};
const PALETTE = [
  ['Basic', ['h', 'x', 'y', 'z']],
  ['Phase', ['s', 'sdg', 't', 'tdg', 'p']],
  ['Rotation', ['rx', 'ry', 'rz', 'sx', 'sxdg', 'u']],
  ['Multi-qubit', ['cx', 'cz', 'cy', 'ch', 'cp', 'crz', 'swap', 'ccx', 'cswap']],
  ['Other', ['measure', 'reset', 'barrier', 'id']],
];
const TEMPLATES = [
  ['Bell pair', 'bell', {}], ['GHZ (4 qubits)', 'ghz', { n: 4 }], ['Grover search |101⟩', 'grover', { marked: '101' }],
  ['Bernstein–Vazirani', 'bv', { secret: '101' }], ['Deutsch–Jozsa', 'dj', { n: 3 }], ['QFT round-trip', 'qft', { n: 3, input: 5 }],
  ['Teleportation', 'teleport', {}], ['Superdense coding', 'superdense', { bits: '11' }], ['Random bits (QRNG)', 'qrng', { n: 4 }],
];

const CELL = 52, BOX = 38, LM = 76, TM = 26;
let uid = 0;

export default function composer(win, args) {
  const st = { qubits: 3, ops: [], name: 'Untitled circuit', path: null, dirty: false, sel: null, tab: 'probs', runs: [] };
  const undo = [], redo = [];
  const snap = () => JSON.stringify({ q: st.qubits, o: st.ops });
  const push = () => { undo.push(snap()); if (undo.length > 200) undo.shift(); redo.length = 0; st.dirty = true; };
  const restore = (s) => { const d = JSON.parse(s); st.qubits = d.q; st.ops = d.o; st.sel = null; st.dirty = true; render(); };

  // ---------------------------------------------------------------- layout
  const backendSel = backendSelect(store.get('settings').default_backend);
  const shotsIn = h('input', { class: 'input', type: 'number', min: 1, max: 100000, value: store.get('settings').default_shots || 1024, style: { width: '84px' }, title: 'Shots' });
  const runBtn = btn('Run', { icon: 'play', cls: 'primary', onclick: () => run() });
  const qCount = h('span', { style: { minWidth: '62px', textAlign: 'center' } });
  const tb = h('div', { class: 'toolbar' },
    btn('', { icon: 'file', title: 'New circuit', onclick: () => newCircuit() }),
    btn('', { icon: 'open', title: 'Open… (Ctrl+O)', onclick: () => openDialog() }),
    btn('', { icon: 'save', title: 'Save (Ctrl+S)', onclick: () => save() }),
    btn('Templates', { icon: 'wand', cls: 'ghost', onclick: (e) => templatesMenu(e) }),
    h('div', { class: 'sep' }),
    btn('', { icon: 'undo', title: 'Undo (Ctrl+Z)', onclick: () => doUndo() }),
    btn('', { icon: 'redo', title: 'Redo (Ctrl+Y)', onclick: () => doRedo() }),
    btn('', { icon: 'trash', title: 'Clear circuit', onclick: async () => { if (st.ops.length && await confirmBox('Clear circuit', 'Remove all gates?', 'Clear', true)) { push(); st.ops = []; st.sel = null; render(); } } }),
    btn('Compact', { icon: 'grid', cls: 'ghost', title: 'Pack gates to the left', onclick: () => { push(); compact(); render(); } }),
    h('div', { class: 'sep' }),
    h('span', { class: 'dim' }, 'Qubits'),
    btn('', { icon: 'minus', cls: 'sm', title: 'Remove qubit', onclick: () => setQubits(st.qubits - 1) }), qCount,
    btn('', { icon: 'plus', cls: 'sm', title: 'Add qubit', onclick: () => setQubits(st.qubits + 1) }),
    h('span', { class: 'spacer' }),
    backendSel, shotsIn, runBtn);
  const palette = h('div', { class: 'cmp-palette' });
  for (const [title, names] of PALETTE) {
    const grid = h('div', { class: 'pg' });
    for (const n of names) {
      const t = h('div', { class: 'gate-tile', title: `${n.toUpperCase()} — ${GATES[n].desc}`, style: { background: GATES[n].color }, text: GATES[n].label });
      t.addEventListener('pointerdown', (e) => startPaletteDrag(e, n, t));
      t.addEventListener('dblclick', () => addGate(n, firstFreeCol(0), 0));
      grid.append(t);
    }
    palette.append(h('div', { class: 'pg-title' }, title), grid);
  }
  palette.append(h('div', { class: 'faint', style: { fontSize: '11.5px', marginTop: '14px', lineHeight: 1.45 } },
    'Drag gates onto the wires. Drag a gate off the circuit to delete it. Click a gate to edit it; arrow keys move it.'));
  const canvas = h('div', { class: 'cmp-canvas', tabindex: 0 });
  const insp = h('div', { class: 'cmp-insp' });
  const tabsEl = h('div', { class: 'tabs' });
  const bp = h('div', { class: 'bp' });
  const bottom = h('div', { class: 'cmp-bottom' }, tabsEl, bp);
  const status = h('div', { class: 'statusbar' });
  const main = h('div', { class: 'cmp-main' }, canvas, bottom);
  win.body.append(tb, h('div', { class: 'cmp' }, palette, main, insp), status);

  const TABS = [['probs', 'Probabilities'], ['bloch', 'Bloch spheres'], ['state', 'Statevector'], ['qasm', 'OpenQASM'], ['results', 'Run results']];
  const renderTabs = () => {
    tabsEl.innerHTML = '';
    for (const [id, label] of TABS) {
      const t = h('div', { class: 'tab' + (st.tab === id ? ' on' : '') }, label, id === 'results' && st.runs.some(r => !FINAL.has(r.status)) ? h('span', { class: 'spinner sm', style: { marginLeft: '6px', display: 'inline-block', verticalAlign: '-2px' } }) : null);
      t.addEventListener('click', () => { st.tab = id; renderTabs(); renderBottom(); });
      tabsEl.append(t);
    }
  };

  // ---------------------------------------------------------------- model helpers
  const span = (o) => { const qs = [...(o.c || []), ...o.t]; return [Math.min(...qs), Math.max(...qs)]; };
  const maxCol = () => st.ops.reduce((m, o) => Math.max(m, o.col), -1);
  const conflicts = (col, lo, hi, ignore) => st.ops.some(o => o !== ignore && o.col === col && (() => { const [a, b] = span(o); return a <= hi && b >= lo; })());
  const firstFreeCol = (row) => { let c = 0; for (const o of st.ops) { const [a, b] = span(o); if (row >= a && row <= b) c = Math.max(c, o.col + 1); } return c; };
  const insertCol = (col) => { for (const o of st.ops) if (o.col >= col) o.col++; };

  function pickQubits(name, row) {
    const nc = GATES[name].nc || 0, nt = GATES[name].nt || 1, need = nc + nt;
    if (need > st.qubits) setQubits(need, true);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    if (nt === 1) {
      const start = clamp(row - nc, 0, st.qubits - need);
      const block = Array.from({ length: need }, (_, i) => start + i);
      const t = block.includes(row) ? row : block[block.length - 1];
      return { c: block.filter(q => q !== t), t: [t] };
    }
    if (nc === 0) { const s = clamp(row, 0, st.qubits - 2); return { c: [], t: [s, s + 1] }; }
    const s = clamp(row - 1, 0, st.qubits - 3);
    return { c: [s], t: [s + 1, s + 2] };
  }

  function addGate(name, col, row) {
    push();
    const q = pickQubits(name, row);
    const o = { id: ++uid, g: name, c: q.c, t: q.t, p: (GATES[name].def || []).slice(), col };
    if (name === 'measure') o.cl = q.t[0];
    const [lo, hi] = span(o);
    if (conflicts(col, lo, hi)) insertCol(col);
    st.ops.push(o);
    st.sel = o.id;
    render();
  }

  function moveOp(o, col, row) {
    const anchor = o.t[0];
    let d = row - anchor;
    const qs = [...o.c, ...o.t];
    d = Math.max(-Math.min(...qs), Math.min(st.qubits - 1 - Math.max(...qs), d));
    if (d === 0 && col === o.col) return;
    push();
    o.c = o.c.map(q => q + d); o.t = o.t.map(q => q + d);
    if (o.g === 'measure' && o.cl === anchor) o.cl = o.t[0];
    o.col = Math.max(0, col);
    const [lo, hi] = span(o);
    if (conflicts(o.col, lo, hi, o)) { for (const x of st.ops) if (x !== o && x.col >= o.col) x.col++; }
    render();
  }

  function removeOp(o) { push(); st.ops = st.ops.filter(x => x !== o); if (st.sel === o.id) st.sel = null; render(); }

  function compact() {
    const next = new Array(st.qubits).fill(0);
    const sorted = st.ops.slice().sort((a, b) => a.col - b.col || span(a)[0] - span(b)[0]);
    for (const o of sorted) {
      const [lo, hi] = span(o);
      let c = 0;
      for (let q = lo; q <= hi; q++) c = Math.max(c, next[q]);
      o.col = c;
      for (let q = lo; q <= hi; q++) next[q] = c + 1;
    }
  }

  function setQubits(n, silent) {
    n = Math.max(1, Math.min(n, 127));
    if (n === st.qubits) return;
    if (n < st.qubits) {
      const lost = st.ops.filter(o => span(o)[1] >= n);
      if (lost.length && !silent) {
        confirmBox('Remove qubit', `Removing q[${n}] deletes ${lost.length} gate(s) that use it.`, 'Remove', true).then(ok => {
          if (!ok) return;
          push(); st.ops = st.ops.filter(o => span(o)[1] < n); st.qubits = n; render();
        });
        return;
      }
      if (!silent) push();
      st.ops = st.ops.filter(o => span(o)[1] < n);
    } else if (!silent) push();
    st.qubits = n;
    if (!silent) render();
  }

  // ---------------------------------------------------------------- QASM
  const ang = (x) => {
    for (const [n, d] of [[1, 1], [1, 2], [1, 4], [3, 4], [1, 3], [2, 3], [1, 8], [3, 2], [2, 1]]) {
      for (const s of [1, -1]) if (Math.abs(x - s * PI * n / d) < 1e-9) return `${s < 0 ? '-' : ''}${n === 1 ? '' : n + '*'}pi${d === 1 ? '' : '/' + d}`;
    }
    return String(+x.toFixed(10));
  };
  function toQasm() {
    const lines = ['OPENQASM 2.0;', 'include "qelib1.inc";', `qreg q[${st.qubits}];`, `creg c[${st.qubits}];`];
    const sorted = st.ops.slice().sort((a, b) => a.col - b.col || span(a)[0] - span(b)[0]);
    let i = 0;
    while (i < sorted.length) {
      const o = sorted[i];
      if (o.g === 'barrier') {
        const qs = [];
        while (i < sorted.length && sorted[i].g === 'barrier' && sorted[i].col === o.col) { qs.push(...sorted[i].t); i++; }
        lines.push(`barrier ${[...new Set(qs)].sort((a, b) => a - b).map(q => `q[${q}]`).join(',')};`);
        continue;
      }
      i++;
      if (o.g === 'measure') { lines.push(`measure q[${o.t[0]}] -> c[${o.cl ?? o.t[0]}];`); continue; }
      if (o.g === 'reset') { lines.push(`reset q[${o.t[0]}];`); continue; }
      const params = o.p && o.p.length ? `(${o.p.map(ang).join(',')})` : '';
      lines.push(`${o.g}${params} ${[...o.c, ...o.t].map(q => `q[${q}]`).join(',')};`);
    }
    return lines.join('\n') + '\n';
  }

  // ---------------------------------------------------------------- render circuit
  let svgEl = null;
  function cellAt(clientX, clientY) {
    if (!svgEl) return null;
    const r = svgEl.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    if (x < LM - 10 || y < TM - 6 || x > r.width || y > TM + st.qubits * CELL + 6) return null;
    return { col: Math.max(0, Math.floor((x - LM) / CELL)), row: Math.max(0, Math.min(st.qubits - 1, Math.floor((y - TM) / CELL))) };
  }
  const cx = (col) => LM + col * CELL + CELL / 2;
  const cy = (q) => TM + q * CELL + CELL / 2;

  function drawCircuit() {
    const cols = Math.max(maxCol() + 4, 16);
    const W = LM + cols * CELL + 20, H = TM + st.qubits * CELL + 30;
    const s = svg('svg', { width: W, height: H });
    svgEl = s;
    s.append(svg('rect', { class: 'cell-hl', x: -100, y: -100, width: BOX + 8, height: BOX + 8, rx: 8, id: 'hl', style: 'display:none' }));
    for (let q = 0; q < st.qubits; q++) {
      s.append(svg('line', { x1: LM - 8, x2: W - 10, y1: cy(q), y2: cy(q), stroke: 'var(--text-faint)', 'stroke-width': 1.3 }));
      const lab = svg('text', { x: 10, y: cy(q) + 4, 'font-size': 12.5, fill: 'var(--text-dim)', 'font-family': 'var(--mono)' }, `q[${q}]`);
      s.append(lab, svg('text', { x: LM - 30, y: cy(q) + 4, 'font-size': 11, fill: 'var(--text-faint)', 'font-family': 'var(--mono)' }, '|0⟩'));
    }
    s.append(svg('text', { x: 10, y: TM + st.qubits * CELL + 18, 'font-size': 11.5, fill: 'var(--text-faint)', 'font-family': 'var(--mono)' }, `c: ${st.qubits} classical bits`));
    for (const o of st.ops) s.append(drawOp(o));
    return s;
  }

  function gateBox(x, y, label, color, sub) {
    const grp = svg('g', {});
    grp.append(svg('rect', { class: 'gbox', x: x - BOX / 2, y: y - BOX / 2, width: BOX, height: BOX, rx: 6, fill: color }));
    grp.append(svg('text', { x, y: y + (sub ? 1 : 5), 'text-anchor': 'middle', 'font-size': label.length > 2 ? 11.5 : 14, 'font-weight': 700, fill: '#fff', 'pointer-events': 'none' }, label));
    if (sub) grp.append(svg('text', { x, y: y + 13, 'text-anchor': 'middle', 'font-size': 8.5, fill: 'rgba(255,255,255,.85)', 'pointer-events': 'none' }, sub));
    return grp;
  }

  function drawOp(o) {
    const G = GATES[o.g] || { label: o.g, color: '#555' };
    const x = cx(o.col);
    const grp = svg('g', { class: 'g-op' + (st.sel === o.id ? ' sel' : ''), 'data-id': o.id });
    const [lo, hi] = span(o);
    const sub = o.p && o.p.length ? o.p.map(v => fmt.angle(v)).join(',') : (o.g === 'measure' ? `c${o.cl ?? o.t[0]}` : null);
    if (hi > lo && o.g !== 'barrier') grp.append(svg('line', { x1: x, x2: x, y1: cy(lo), y2: cy(hi), stroke: G.color, 'stroke-width': 2.5 }));
    for (const c of o.c || []) grp.append(svg('circle', { cx: x, cy: cy(c), r: 7, fill: G.color, class: 'selring' }));
    if (o.g === 'cx' || o.g === 'ccx') {
      const t = o.t[0];
      grp.append(svg('circle', { cx: x, cy: cy(t), r: 13, fill: G.color, class: 'selring' }));
      grp.append(svg('path', { d: `M${x - 8} ${cy(t)}h16M${x} ${cy(t) - 8}v16`, stroke: '#fff', 'stroke-width': 2.4 }));
    } else if (o.g === 'cz') {
      grp.append(svg('circle', { cx: x, cy: cy(o.t[0]), r: 7, fill: G.color, class: 'selring' }));
    } else if (o.g === 'swap' || o.g === 'cswap') {
      for (const t of o.t) grp.append(svg('path', { d: `M${x - 7} ${cy(t) - 7}l14 14M${x + 7} ${cy(t) - 7}l-14 14`, stroke: G.color, 'stroke-width': 3, class: 'selring' }));
      grp.append(svg('rect', { x: x - 14, y: cy(lo) - 14, width: 28, height: cy(hi) - cy(lo) + 28, fill: 'transparent' }));
    } else if (o.g === 'barrier') {
      grp.append(svg('rect', { x: x - 10, y: cy(o.t[0]) - CELL / 2, width: 20, height: CELL, fill: 'rgba(148,163,184,.12)', class: 'gbox' }));
      grp.append(svg('line', { x1: x, x2: x, y1: cy(o.t[0]) - CELL / 2, y2: cy(o.t[0]) + CELL / 2, stroke: 'var(--text-dim)', 'stroke-width': 2, 'stroke-dasharray': '4 3' }));
    } else if (o.g === 'measure') {
      const y = cy(o.t[0]);
      const gb = gateBox(x, y, '', G.color);
      gb.append(svg('path', { d: `M${x - 11} ${y + 4}a11 11 0 0 1 22 0`, stroke: '#fff', 'stroke-width': 2, fill: 'none' }));
      gb.append(svg('path', { d: `M${x} ${y + 5}l7 -10`, stroke: '#fff', 'stroke-width': 2 }));
      gb.append(svg('text', { x, y: y + 15, 'text-anchor': 'middle', 'font-size': 8.5, fill: 'rgba(255,255,255,.9)' }, `c${o.cl ?? o.t[0]}`));
      grp.append(gb);
    } else {
      const lbl = ['cy', 'ch', 'cp', 'crz'].includes(o.g) ? { cy: 'Y', ch: 'H', cp: 'P', crz: 'Rz' }[o.g] : G.label;
      grp.append(gateBox(x, cy(o.t[0]), lbl, G.color, sub));
    }
    grp.addEventListener('pointerdown', (e) => startOpDrag(e, o, grp));
    grp.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      st.sel = o.id; render();
      contextMenu(e.clientX, e.clientY, [
        { label: 'Delete', icon: 'trash', shortcut: 'Del', action: () => removeOp(o), danger: true },
        { label: 'Duplicate', icon: 'copy', action: () => { push(); const c = { ...JSON.parse(JSON.stringify(o)), id: ++uid, col: o.col + 1 }; const [a, b] = span(c); if (conflicts(c.col, a, b)) insertCol(c.col); st.ops.push(c); st.sel = c.id; render(); } },
        '-',
        { label: 'Move left', icon: 'back', disabled: o.col === 0, action: () => moveOp(o, o.col - 1, o.t[0]) },
        { label: 'Move right', icon: 'fwd', action: () => moveOp(o, o.col + 1, o.t[0]) },
      ]);
    });
    return grp;
  }

  // ---------------------------------------------------------------- drag & drop
  function ghostFor(name) {
    return h('div', { class: 'gate-tile drag-ghost', style: { background: GATES[name].color }, text: GATES[name].label });
  }
  function highlight(cell) {
    const hl = svgEl?.querySelector('#hl');
    if (!hl) return;
    if (!cell) { hl.style.display = 'none'; return; }
    hl.style.display = '';
    hl.setAttribute('x', cx(cell.col) - BOX / 2 - 4); hl.setAttribute('y', cy(cell.row) - BOX / 2 - 4);
  }
  function dragLoop(e, name, onDrop, onCancel, threshold = 0) {
    const sx = e.clientX, sy = e.clientY;
    let ghost = null, cell = null;
    const move = (ev) => {
      if (!ghost && Math.hypot(ev.clientX - sx, ev.clientY - sy) < threshold) return;
      if (!ghost) { ghost = ghostFor(name); document.body.append(ghost); }
      ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px';
      cell = cellAt(ev.clientX, ev.clientY);
      highlight(cell);
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up);
      highlight(null);
      if (!ghost) { onCancel && onCancel(false); return; }
      ghost.remove();
      const overCanvas = canvas.contains(document.elementFromPoint(ev.clientX, ev.clientY));
      if (cell && overCanvas) onDrop(cell); else onCancel && onCancel(true);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }
  function startPaletteDrag(e, name) {
    e.preventDefault();
    dragLoop(e, name, (cell) => addGate(name, cell.col, cell.row), null, 3);
  }
  function startOpDrag(e, o, grp) {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault();
    canvas.focus();
    dragLoop(e, o.g, (cell) => { grp.style.opacity = ''; moveOp(o, cell.col, cell.row); }, (dragged) => {
      grp.style.opacity = '';
      if (dragged) removeOp(o); else { st.sel = o.id; render(); }
    }, 5);
    setTimeout(() => { if (!grp.isConnected) return; }, 0);
  }
  canvas.addEventListener('pointerdown', (e) => { if (e.target === canvas || e.target.tagName === 'svg' || e.target.tagName === 'line') { if (st.sel) { st.sel = null; render(); } } });
  canvas.addEventListener('dblclick', (e) => {
    if (e.target.closest('.g-op')) return;
    const c = cellAt(e.clientX, e.clientY);
    if (c) addGate('h', c.col, c.row);
  });
  canvas.addEventListener('keydown', (e) => {
    const o = st.ops.find(x => x.id === st.sel);
    if (!o) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeOp(o); }
    if (e.key === 'ArrowLeft' && o.col > 0) { e.preventDefault(); moveOp(o, o.col - 1, o.t[0]); }
    if (e.key === 'ArrowRight') { e.preventDefault(); moveOp(o, o.col + 1, o.t[0]); }
    if (e.key === 'ArrowUp') { e.preventDefault(); moveOp(o, o.col, o.t[0] - 1); }
    if (e.key === 'ArrowDown') { e.preventDefault(); moveOp(o, o.col, o.t[0] + 1); }
    if (e.key === 'Escape') { st.sel = null; render(); }
  });
  win.el.addEventListener('keydown', (e) => {
    if (!e.ctrlKey) return;
    const k = e.key.toLowerCase();
    if (k === 'z') { e.preventDefault(); doUndo(); }
    if (k === 'y') { e.preventDefault(); doRedo(); }
    if (k === 's') { e.preventDefault(); save(e.shiftKey); }
    if (k === 'o') { e.preventDefault(); openDialog(); }
    if (k === 'enter') { e.preventDefault(); run(); }
  });
  function doUndo() { if (!undo.length) return; redo.push(snap()); restore(undo.pop()); }
  function doRedo() { if (!redo.length) return; undo.push(snap()); restore(redo.pop()); }

  // ---------------------------------------------------------------- inspector
  function renderInspector() {
    insp.innerHTML = '';
    const o = st.ops.find(x => x.id === st.sel);
    if (!o) {
      const counts = {};
      for (const x of st.ops) counts[x.g] = (counts[x.g] || 0) + 1;
      const twoq = st.ops.filter(x => (x.c?.length || 0) + x.t.length > 1 && x.g !== 'barrier').length;
      insp.append(h('div', { style: { fontWeight: 600 } }, st.name),
        h('div', { class: 'kv' }, h('span', null, 'Qubits'), h('span', null, st.qubits), h('span', null, 'Gates'), h('span', null, st.ops.filter(x => x.g !== 'barrier').length),
          h('span', null, 'Depth'), h('span', null, depth()), h('span', null, '2-qubit gates'), h('span', null, twoq),
          h('span', null, 'Measurements'), h('span', null, counts.measure || 0)),
        h('div', { class: 'faint', style: { fontSize: '12px', lineHeight: 1.5 } },
          counts.measure ? '' : 'No measurements: all qubits are measured automatically when you run.',
        ),
        h('div', { class: 'col', style: { gap: '6px' } },
          btn('Measure all', { icon: 'chart', cls: 'sm', onclick: () => { push(); const col = maxCol() + 1; for (let q = 0; q < st.qubits; q++) st.ops.push({ id: ++uid, g: 'measure', c: [], t: [q], p: [], col, cl: q }); render(); } }),
          btn('Transpile preview', { icon: 'chip', cls: 'sm', onclick: () => transpilePreview() }),
          btn('Open in QASM Studio', { icon: 'code', cls: 'sm', onclick: () => openInEditor() })));
      return;
    }
    const G = GATES[o.g];
    insp.append(h('div', { class: 'row' }, h('div', { class: 'gate-tile', style: { background: G.color, cursor: 'default' }, text: G.label }), h('div', null, h('div', { style: { fontWeight: 600 } }, o.g.toUpperCase()), h('div', { class: 'faint', style: { fontSize: '11.5px' } }, `column ${o.col}`))),
      h('div', { class: 'dim', style: { fontSize: '12px' } }, G.desc));
    const qsel = (val, onchange) => {
      const s = h('select', { class: 'input' });
      for (let q = 0; q < st.qubits; q++) s.append(h('option', { value: q, selected: q === val }, `q[${q}]`));
      s.addEventListener('change', () => onchange(+s.value));
      return s;
    };
    const setQ = (kind, i, v) => {
      const all = [...o.c, ...o.t];
      if (all.includes(v) && (kind === 'c' ? o.c[i] : o.t[i]) !== v) { errToast(new Error('A qubit can only be used once per gate.')); renderInspector(); return; }
      push(); o[kind][i] = v;
      if (o.g === 'measure' && kind === 't') o.cl = o.cl ?? v;
      const [lo, hi] = span(o);
      if (conflicts(o.col, lo, hi, o)) { for (const x of st.ops) if (x !== o && x.col >= o.col) x.col++; }
      render();
    };
    (o.c || []).forEach((q, i) => insp.append(h('label', { class: 'field' }, `Control ${o.c.length > 1 ? i + 1 : ''}`, qsel(q, (v) => setQ('c', i, v)))));
    o.t.forEach((q, i) => insp.append(h('label', { class: 'field' }, o.t.length > 1 ? `Target ${i + 1}` : (o.c?.length ? 'Target' : 'Qubit'), qsel(q, (v) => setQ('t', i, v)))));
    if (o.g === 'measure') {
      const s = h('select', { class: 'input' });
      for (let c = 0; c < st.qubits; c++) s.append(h('option', { value: c, selected: c === (o.cl ?? o.t[0]) }, `c[${c}]`));
      s.addEventListener('change', () => { push(); o.cl = +s.value; render(); });
      insp.append(h('label', { class: 'field' }, 'Classical bit', s));
    }
    (G.params || []).forEach((pn, i) => {
      const inp = h('input', { class: 'input mono', value: fmt.angle(o.p[i]).replace('π', 'pi') });
      const apply = () => { try { const v = parseAngle(inp.value); push(); o.p[i] = v; render(); } catch (e) { errToast(e); } };
      inp.addEventListener('change', apply);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') apply(); });
      const quick = h('div', { class: 'row wrap', style: { gap: '4px' } }, ...['pi/4', 'pi/2', 'pi', '-pi/2'].map(v => h('button', { class: 'btn sm', onclick: () => { inp.value = v; apply(); } }, v.replace('pi', 'π'))));
      insp.append(h('label', { class: 'field' }, `${pn} (radians, e.g. pi/3)`, inp), quick);
    });
    insp.append(h('div', { class: 'row', style: { marginTop: '6px' } },
      btn('Delete', { icon: 'trash', cls: 'sm danger', onclick: () => removeOp(o) }),
      btn('Deselect', { cls: 'sm ghost', onclick: () => { st.sel = null; render(); } })));
  }

  function depth() {
    const d = new Array(st.qubits).fill(0);
    for (const o of st.ops.slice().sort((a, b) => a.col - b.col)) {
      if (o.g === 'barrier') continue;
      const qs = [...o.c, ...o.t];
      const m = Math.max(...qs.map(q => d[q])) + 1;
      qs.forEach(q => { d[q] = m; });
    }
    return Math.max(0, ...d);
  }

  // ---------------------------------------------------------------- bottom panels
  let sim = null;
  function renderBottom() {
    bp.innerHTML = '';
    if (st.tab === 'qasm') {
      const code = toQasm();
      bp.append(h('div', { class: 'row', style: { marginBottom: '8px' } },
        btn('Copy', { icon: 'copy', cls: 'sm', onclick: () => copyText(code) }),
        btn('Open in QASM Studio', { icon: 'code', cls: 'sm', onclick: () => openInEditor() }),
        btn('Import QASM…', { icon: 'upload', cls: 'sm', onclick: () => importDialog() }),
        btn('Export .qasm', { icon: 'download', cls: 'sm', onclick: () => exportQasm() })),
        h('pre', { class: 'code' }, code));
      return;
    }
    if (st.tab === 'results') { renderResults(); return; }
    if (!sim) {
      bp.append(h('div', { class: 'empty' }, `Live preview is available up to ${MAX_PREVIEW_QUBITS} qubits. Run the circuit to see results.`));
      return;
    }
    const n = st.qubits;
    const note = sim.exact ? null : h('div', { class: 'warn', style: { fontSize: '12px', marginBottom: '6px' } }, 'Preview ignores reset operations; run the circuit for exact behaviour.');
    if (st.tab === 'probs') {
      const pr = sim.sv.probs();
      const obj = {};
      for (let i = 0; i < pr.length; i++) if (pr[i] > 1e-9 || n <= 4) obj[stateLabel(i, n)] = pr[i];
      bp.append(note || '', histogram(Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, Math.round(v * 1e6)])), { height: 200, max: 64, isProb: true }));
    } else if (st.tab === 'bloch') {
      const row = h('div', { class: 'bloch-row' });
      for (let q = 0; q < n; q++) {
        const b = sim.sv.bloch(q);
        const c = h('canvas');
        const len = Math.hypot(b.x, b.y, b.z);
        row.append(h('div', { class: 'bloch-cell' }, c, h('div', { class: 'mono' }, `q[${q}]`), h('div', { style: { fontSize: '11px' } }, `P(1)=${(b.p1 * 100).toFixed(1)}%${len < 0.98 ? ' · entangled' : ''}`)));
        requestAnimationFrame(() => renderBloch(c, b, { size: 150 }));
      }
      bp.append(note || '', row);
    } else if (st.tab === 'state') {
      const { re, im } = sim.sv;
      const tbl = h('table', { class: 'grid' }, h('thead', null, h('tr', null, h('th', null, 'Basis state'), h('th', null, 'Amplitude'), h('th', null, 'Magnitude'), h('th', null, 'Phase'), h('th', null, 'Probability'))));
      const tbody = h('tbody');
      let shown = 0;
      for (let i = 0; i < re.length && shown < 256; i++) {
        const p = re[i] ** 2 + im[i] ** 2;
        if (p < 1e-10) continue;
        shown++;
        const ph = Math.atan2(im[i], re[i]);
        const hue = ((ph / (2 * PI)) * 360 + 360) % 360;
        tbody.append(h('tr', null, h('td', { class: 'mono' }, `|${stateLabel(i, n)}⟩`), h('td', { class: 'mono' }, `${re[i].toFixed(4)} ${im[i] < 0 ? '−' : '+'} ${Math.abs(im[i]).toFixed(4)}i`),
          h('td', null, Math.sqrt(p).toFixed(4)), h('td', null, h('span', { class: 'row', style: { gap: '6px' } }, h('span', { class: 'dot', style: { background: `hsl(${hue},80%,60%)` } }), fmt.angle(ph))),
          h('td', null, h('div', { class: 'row' }, h('div', { class: 'progress', style: { width: '90px' } }, h('i', { style: { width: `${p * 100}%` } })), `${(p * 100).toFixed(2)}%`))));
      }
      tbl.append(tbody);
      bp.append(note || '', tbl);
    }
  }

  function idealDistribution() {
    if (!sim || !sim.exact) return null;
    const n = st.qubits;
    const meas = st.ops.filter(o => o.g === 'measure');
    // ideal overlay only makes sense when every measurement is terminal
    for (const m of meas) {
      if (st.ops.some(o => o !== m && o.col > m.col && o.g !== 'barrier' && o.g !== 'measure' && [...o.c, ...o.t].includes(m.t[0]))) return null;
    }
    const pr = sim.sv.probs();
    const out = {};
    for (let i = 0; i < pr.length; i++) {
      if (pr[i] < 1e-12) continue;
      let key;
      if (!meas.length) key = stateLabel(i, n);
      else {
        const bits = new Array(n).fill('0');
        for (const m of meas) bits[n - 1 - (m.cl ?? m.t[0])] = (i >> m.t[0]) & 1 ? '1' : '0';
        key = bits.join('');
      }
      out[key] = (out[key] || 0) + pr[i];
    }
    return out;
  }

  function renderResults() {
    if (!st.runs.length) {
      bp.append(h('div', { class: 'empty' }, g('play', 40), h('div', null, 'Run the circuit on the simulator or a real IBM quantum computer.'), h('div', { class: 'faint' }, 'Tip: Ctrl+Enter runs.')));
      return;
    }
    const sel = h('select', { class: 'input' });
    st.runs.forEach((r, i) => sel.append(h('option', { value: i, selected: i === (st.runSel || 0) }, `${fmt.time(r.created)} · ${r.backend_name} · ${r.status}`)));
    sel.addEventListener('change', () => { st.runSel = +sel.value; renderBottom(); });
    const r = st.runs[st.runSel || 0];
    bp.append(h('div', { class: 'row', style: { marginBottom: '8px' } }, sel, pill(r.status), r.kind === 'qpu' ? h('span', { class: 'tag qpu' }, 'real QPU') : h('span', { class: 'tag' }, r.kind),
      r.queue_position ? h('span', { class: 'dim' }, `queue position ${r.queue_position}`) : null,
      h('span', { class: 'spacer' }),
      FINAL.has(r.status) ? null : btn('Cancel', { cls: 'sm', icon: 'stop', onclick: () => api.post(`/api/jobs/${r.id}/cancel`).catch(errToast) }),
      btn('Details', { cls: 'sm', icon: 'info', onclick: () => win.wm?.open('jobs', [r.id]) || import('../wm.js').then(m => m.wm.open('jobs', [r.id])) })));
    if (r.status === 'ERROR') { bp.append(h('div', { class: 'danger' }, r.error || 'Job failed.')); return; }
    if (!r.counts) {
      bp.append(h('div', { class: 'empty' }, h('div', { class: 'spinner' }), h('div', null, r.kind === 'qpu' ? `Waiting for ${r.backend_name}… (${r.status})` : 'Running…'),
        r.kind === 'qpu' ? h('div', { class: 'faint' }, 'Real hardware jobs wait in IBM’s queue. You can keep working; you will be notified when results arrive.') : null));
      return;
    }
    bp.append(histogram(r.counts, { ideal: r.ideal, height: 190 }));
  }

  // ---------------------------------------------------------------- run
  async function run() {
    if (!st.ops.length) { toast('Empty circuit', 'Add some gates first.', 'warn', { record: false }); return; }
    const backend = backendSel.value;
    const shots = Math.max(1, Math.min(100000, +shotsIn.value || 1024));
    runBtn.disabled = true;
    const job = await submitJob({ qasm: toQasm(), backend, shots, name: st.name, source: 'composer' });
    runBtn.disabled = false;
    if (!job) return;
    const ideal = idealDistribution();
    const rec = { ...job, ideal };
    st.runs.unshift(rec); st.runSel = 0; st.tab = 'results';
    renderTabs(); renderBottom();
    waitJob(job.id, (j) => { Object.assign(rec, j, { ideal }); if (st.tab === 'results') renderBottom(); renderTabs(); }).then((j) => {
      if (j) Object.assign(rec, j, { counts: j.results?.[0]?.counts, ideal });
      renderTabs(); if (st.tab === 'results') renderBottom();
    });
  }

  async function transpilePreview() {
    const backend = backendSel.value;
    if (!isQpu(backend) && !backend.startsWith('noisy:')) { toast('Pick a QPU', 'Select a real or emulated IBM backend in the toolbar first.', 'info', { record: false }); return; }
    const target = backend === 'least_busy' ? (store.get('backends')[0]?.name) : backend;
    const body = h('div', { class: 'col' }, h('div', { class: 'center', style: { padding: '30px' } }, h('div', { class: 'spinner' })));
    dialog({ title: `Transpiled for ${target}`, body, wide: true, icon: 'chip' });
    try {
      const r = await api.post('/api/ibm/transpile', { qasm: toQasm(), backend: target, optimization_level: store.get('settings').optimization_level ?? 2 });
      body.innerHTML = '';
      body.append(h('div', { class: 'kv' }, h('span', null, 'Depth'), h('span', null, r.depth), h('span', null, 'Size'), h('span', null, r.size), h('span', null, 'Two-qubit gates'), h('span', null, r.two_qubit_gates),
        h('span', null, 'Gate counts'), h('span', { class: 'mono' }, JSON.stringify(r.ops)), h('span', null, 'Physical qubits'), h('span', { class: 'mono' }, JSON.stringify(r.physical_qubits))),
        h('pre', { class: 'code', style: { maxHeight: '360px' } }, r.drawing));
    } catch (e) { body.innerHTML = ''; body.append(h('div', { class: 'danger' }, e.message)); }
  }

  // ---------------------------------------------------------------- files
  function setTitle() { win.setTitle(`${st.name}${st.dirty ? ' •' : ''} — Quantum Composer`); }
  async function newCircuit() {
    if (st.dirty && st.ops.length && !(await confirmBox('New circuit', 'Discard unsaved changes?', 'Discard', true))) return;
    st.ops = []; st.qubits = 3; st.name = 'Untitled circuit'; st.path = null; st.sel = null; undo.length = 0; redo.length = 0; st.dirty = false; render();
  }
  async function save(as = false) {
    let path = st.path;
    if (!path || as || !path.endsWith('.qc')) {
      path = await fileDialog({ mode: 'save', start: '/Circuits', name: (st.name || 'circuit').replace(/[^\w\- ]+/g, '') + '.qc', exts: ['qc'] });
      if (!path) return;
    }
    try {
      st.name = path.split('/').pop().replace(/\.qc$/, '');
      await api.fs.write(path, JSON.stringify({ format: 'quantumos-composer', version: 1, name: st.name, qubits: st.qubits, ops: st.ops.map(({ id, ...rest }) => rest) }, null, 1));
      st.path = path; st.dirty = false; setTitle();
      toast('Saved', path, 'success', { record: false, timeout: 2000 });
    } catch (e) { errToast(e, 'Save failed'); }
  }
  async function exportQasm() {
    const path = await fileDialog({ mode: 'save', start: '/Circuits', name: (st.name || 'circuit').replace(/[^\w\- ]+/g, '') + '.qasm', exts: ['qasm'] });
    if (!path) return;
    try { await api.fs.write(path, toQasm()); toast('Exported', path, 'success', { record: false }); } catch (e) { errToast(e); }
  }
  async function openDialog() {
    const path = await fileDialog({ mode: 'open', start: '/Circuits', exts: ['qc', 'qasm'] });
    if (path) loadFile(path);
  }
  async function loadFile(path) {
    try {
      const text = await api.fs.read(path);
      if (path.endsWith('.qc')) {
        const d = JSON.parse(text);
        st.qubits = d.qubits; st.ops = d.ops.map(o => ({ ...o, id: ++uid, c: o.c || [], p: o.p || [] }));
        st.name = d.name || path.split('/').pop().replace(/\.qc$/, '');
      } else {
        await loadQasm(text, path.split('/').pop().replace(/\.qasm$/, ''), false);
      }
      st.path = path; st.sel = null; st.dirty = false; undo.length = 0; redo.length = 0;
      render();
    } catch (e) { errToast(e, 'Could not open circuit'); }
  }
  async function loadQasm(text, name, record = true) {
    const d = await api.post('/api/circuit/import', { qasm: text });
    if (record) push();
    st.qubits = Math.max(1, d.qubits);
    st.ops = d.ops.map(o => ({ ...o, id: ++uid, c: o.c || [], p: o.p || [] }));
    st.name = name || st.name;
    if (d.converted) toast('Circuit converted', 'Some gates were decomposed into composer gates.', 'info', { record: false });
    render();
  }
  function importDialog() {
    const ta = h('textarea', { class: 'input mono', rows: 14, style: { width: '100%' }, placeholder: 'Paste OpenQASM 2.0 or 3.0 code' });
    dialog({ title: 'Import OpenQASM', body: ta, wide: true, icon: 'upload', buttons: [{ label: 'Cancel', value: null }, { label: 'Import', primary: true, value: () => ta.value }] })
      .then(t => { if (t) loadQasm(t, 'Imported circuit').catch(e => errToast(e, 'Import failed')); });
  }
  async function openInEditor() {
    const { wm } = await import('../wm.js');
    const p = `/Circuits/${(st.name || 'circuit').replace(/[^\w\- ]+/g, '')}.qasm`;
    try { await api.fs.write(p, toQasm()); wm.open('editor', [p]); } catch (e) { errToast(e); }
  }
  function templatesMenu(e) {
    const r = e.currentTarget.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 4, TEMPLATES.map(([label, id, params]) => ({
      label, icon: 'atom', action: async () => {
        try { const res = await api.post(`/api/algorithms/${id}`, { params }); await loadQasm(res.qasm, label); st.path = null; setTitle(); } catch (err) { errToast(err); }
      },
    })));
  }

  // ---------------------------------------------------------------- render
  function render() {
    qCount.textContent = `${st.qubits}`;
    const scroll = { l: canvas.scrollLeft, t: canvas.scrollTop };
    canvas.innerHTML = '';
    canvas.append(drawCircuit());
    canvas.scrollLeft = scroll.l; canvas.scrollTop = scroll.t;
    const res = simulate(st.qubits, st.ops);
    sim = res;
    renderInspector();
    renderTabs();
    renderBottom();
    setTitle();
    status.innerHTML = '';
    status.append(h('span', null, `${st.qubits} qubits`), h('span', null, `${st.ops.length} operations`), h('span', null, `depth ${depth()}`),
      h('span', null, st.path || 'not saved'), h('span', { class: 'spacer' }),
      h('span', null, sim ? 'live statevector preview' : 'preview off (too many qubits)'));
  }

  win.on('close', () => backendSel._dispose && backendSel._dispose());

  // initial content
  if (args && args[0]) loadFile(args[0]);
  else {
    st.ops = [
      { id: ++uid, g: 'h', c: [], t: [0], p: [], col: 0 },
      { id: ++uid, g: 'cx', c: [0], t: [1], p: [], col: 1 },
      { id: ++uid, g: 'measure', c: [], t: [0], p: [], col: 2, cl: 0 },
      { id: ++uid, g: 'measure', c: [], t: [1], p: [], col: 2, cl: 1 },
    ];
    st.qubits = 2;
    st.name = 'Bell pair';
    render();
  }

  return {
    handleArgs(a) { if (a[0]) loadFile(a[0]); },
    async beforeClose() { if (st.dirty && st.ops.length) return confirmBox('Close Composer', `Discard unsaved changes to "${st.name}"?`, 'Discard', true); return true; },
    loadQasm,
  };
}
