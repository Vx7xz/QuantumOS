// Bloch Sphere: single-qubit playground with state tomography on simulator or real hardware.
import { waitJob, store } from '../api.js';
import { renderBloch } from '../blochdraw.js';
import { StateVector } from '../qsim.js';
import { backendSelect, btn, fmt, h, parseAngle, pill, errToast, submitJob } from '../ui.js';

const PI = Math.PI;
const GATES = [['H', 'h'], ['X', 'x'], ['Y', 'y'], ['Z', 'z'], ['S', 's'], ['S†', 'sdg'], ['T', 't'], ['T†', 'tdg'], ['√X', 'sx']];

export default function bloch(win) {
  const st = { seq: [], yaw: -2.0, pitch: 0.35, measured: null };
  const canvas = h('canvas', { style: { cursor: 'grab', touchAction: 'none' } });
  const stage = h('div', { class: 'center', style: { flex: 1, minHeight: 0, minWidth: 0 } }, canvas);
  const side = h('div', { class: 'col', style: { width: '340px', flexShrink: 0, padding: '14px', overflowY: 'auto', borderLeft: '1px solid var(--border)', gap: '12px' } });
  win.body.append(h('div', { class: 'split' }, stage, side));
  const angleIn = h('input', { class: 'input mono', value: 'pi/4', style: { width: '90px' } });
  const stateBox = h('div', { class: 'card col', style: { gap: '6px' } });
  const seqBox = h('div', { class: 'row wrap', style: { gap: '4px', minHeight: '28px' } });
  const backendSel = backendSelect('simulator', { width: '100%' });
  const tomoBox = h('div', { class: 'col', style: { gap: '6px' } });

  const gateBtns = h('div', { class: 'row wrap', style: { gap: '6px' } }, ...GATES.map(([l, g]) => btn(l, { cls: 'sm', onclick: () => apply({ g, p: [] }) })));
  const rotBtns = h('div', { class: 'row wrap', style: { gap: '6px' } }, angleIn,
    ...['rx', 'ry', 'rz'].map(g => btn(g.toUpperCase().replace('R', 'R'), { cls: 'sm', onclick: () => { try { apply({ g, p: [parseAngle(angleIn.value)] }); } catch (e) { errToast(e); } } })));
  side.append(
    h('div', null, h('h3', { style: { margin: '0 0 6px' } }, 'Gates'), gateBtns),
    h('div', null, h('div', { class: 'dim', style: { fontSize: '12px', margin: '4px 0' } }, 'Rotations (angle in radians, e.g. pi/3)'), rotBtns),
    h('div', null, h('div', { class: 'row' }, h('h3', { class: 'grow', style: { margin: '6px 0' } }, 'Sequence'), btn('Undo', { cls: 'sm ghost', icon: 'undo', onclick: () => { st.seq.pop(); st.measured = null; update(); } }), btn('Reset', { cls: 'sm ghost', icon: 'refresh', onclick: () => { st.seq = []; st.measured = null; update(); } })), seqBox),
    stateBox,
    h('div', { class: 'card col' }, h('h3', { style: { margin: 0 } }, 'Measure the state (tomography)'),
      h('div', { class: 'dim', style: { fontSize: '12px', lineHeight: 1.5 } }, 'Runs three circuits that measure the qubit along X, Y and Z, then rebuilds the Bloch vector from the statistics. Choose a real QPU to see how hardware noise shrinks the vector.'),
      backendSel, btn('Run tomography', { icon: 'play', cls: 'primary', onclick: () => tomography() }), tomoBox));

  const vec = () => {
    const sv = new StateVector(1);
    for (const o of st.seq) sv.op({ ...o, t: [0], c: [] });
    return { sv, b: sv.bloch(0) };
  };

  function draw() {
    const r = stage.getBoundingClientRect();
    const size = Math.max(200, Math.min(r.width, r.height) - 30);
    renderBloch(canvas, vec().b, { size, yaw: st.yaw, pitch: st.pitch, measured: st.measured });
  }

  function update() {
    const { sv, b } = vec();
    seqBox.innerHTML = '';
    if (!st.seq.length) seqBox.append(h('span', { class: 'faint' }, 'Start state |0⟩ — apply gates above'));
    st.seq.forEach(o => seqBox.append(h('span', { class: 'tag mono' }, o.p.length ? `${o.g}(${fmt.angle(o.p[0])})` : o.g)));
    const a0 = [sv.re[0], sv.im[0]], a1 = [sv.re[1], sv.im[1]];
    const theta = Math.acos(Math.max(-1, Math.min(1, b.z)));
    const phi = Math.atan2(b.y, b.x);
    const c = (z) => `${z[0].toFixed(3)}${z[1] < 0 ? ' − ' : ' + '}${Math.abs(z[1]).toFixed(3)}i`;
    stateBox.innerHTML = '';
    stateBox.append(h('h3', { style: { margin: 0 } }, 'State'),
      h('div', { class: 'mono', style: { fontSize: '13px' } }, `|ψ⟩ = (${c(a0)})|0⟩ + (${c(a1)})|1⟩`),
      h('div', { class: 'kv' }, h('span', null, 'Bloch vector'), h('span', { class: 'mono' }, `(${b.x.toFixed(3)}, ${b.y.toFixed(3)}, ${b.z.toFixed(3)})`),
        h('span', null, 'θ, φ'), h('span', { class: 'mono' }, `${fmt.angle(theta)}, ${fmt.angle(phi)}`),
        h('span', null, 'P(0) / P(1)'), h('span', { class: 'mono' }, `${((1 + b.z) * 50).toFixed(1)}% / ${((1 - b.z) * 50).toFixed(1)}%`)));
    draw();
  }

  function apply(o) { st.seq.push(o); st.measured = null; update(); }

  // drag to rotate camera
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
    const sx = e.clientX, sy = e.clientY, y0 = st.yaw, p0 = st.pitch;
    const move = (ev) => { st.yaw = y0 + (ev.clientX - sx) * 0.01; st.pitch = Math.max(-1.3, Math.min(1.3, p0 + (ev.clientY - sy) * 0.01)); draw(); };
    const up = () => { canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); canvas.style.cursor = 'grab'; };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
  });

  function prepQasm(basis) {
    const lines = ['OPENQASM 2.0;', 'include "qelib1.inc";', 'qreg q[1];', 'creg c[1];'];
    for (const o of st.seq) lines.push(`${o.g}${o.p.length ? `(${o.p[0]})` : ''} q[0];`);
    if (basis === 'x') lines.push('h q[0];');
    if (basis === 'y') lines.push('sdg q[0];', 'h q[0];');
    lines.push('measure q[0] -> c[0];');
    return lines.join('\n') + '\n';
  }

  async function tomography() {
    const circuits = ['x', 'y', 'z'].map(prepQasm);
    const job = await submitJob({ circuits, backend: backendSel.value, shots: 2000, name: 'bloch-tomography', source: 'bloch' });
    if (!job) return;
    const show = (j) => {
      tomoBox.innerHTML = '';
      tomoBox.append(h('div', { class: 'row' }, pill(j.status), h('span', { class: 'dim' }, j.backend_name), j.queue_position ? h('span', { class: 'dim' }, `queue #${j.queue_position}`) : null));
      if (j.error) tomoBox.append(h('div', { class: 'danger' }, j.error));
    };
    show(job);
    const j = await waitJob(job.id, show);
    if (!j) return;
    show(j);
    if (j.status !== 'DONE') return;
    const exp = j.results.map(r => { const n0 = r.counts['0'] || 0, n1 = r.counts['1'] || 0; return (n0 - n1) / (n0 + n1); });
    st.measured = { x: exp[0], y: exp[1], z: exp[2] };
    const ideal = vec().b;
    const len = Math.hypot(exp[0], exp[1], exp[2]);
    const fid = 0.5 * (1 + ideal.x * exp[0] + ideal.y * exp[1] + ideal.z * exp[2]);
    tomoBox.append(h('div', { class: 'kv' },
      h('span', null, 'Measured vector'), h('span', { class: 'mono' }, `(${exp.map(v => v.toFixed(3)).join(', ')})`),
      h('span', null, 'Length (purity)'), h('span', null, len.toFixed(3)),
      h('span', null, 'State fidelity'), h('span', null, h('b', null, `${(fid * 100).toFixed(2)}%`))),
      h('div', { class: 'faint', style: { fontSize: '11.5px' } }, 'Dashed yellow arrow on the sphere = measured state.'));
    draw();
  }

  const ro = new ResizeObserver(draw);
  ro.observe(stage);
  win.on('close', () => { ro.disconnect(); backendSel._dispose && backendSel._dispose(); });
  apply({ g: 'h', p: [] });
}
