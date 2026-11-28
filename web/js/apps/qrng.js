// Quantum RNG: harvests physical randomness from qubits and turns it into numbers.
import { api, store, waitJob } from '../api.js';
import { backendSelect, btn, copyText, errToast, h, pill, submitJob, switchEl } from '../ui.js';

export default function qrng(win) {
  let pool = [];         // array of 0/1
  let source = null;
  let debias = true;
  let harvesting = false;
  const display = h('div', { class: 'qrng-display' }, '—');
  const info = h('div', { class: 'row wrap', style: { gap: '16px', fontSize: '12.5px' } });
  const canvas = h('canvas', { width: 600, height: 120, style: { width: '100%', height: '120px', borderRadius: '8px', border: '1px solid var(--border)', imageRendering: 'pixelated', background: 'var(--code-bg)' } });
  const backendSel = backendSelect('simulator', { width: '220px' });
  const harvestBtn = btn('Harvest entropy', { icon: 'zap', cls: 'primary', onclick: () => harvest() });
  const jobLine = h('div', { class: 'row', style: { minHeight: '26px' } });

  const minIn = h('input', { class: 'input', type: 'number', value: 1, style: { width: '90px' } });
  const maxIn = h('input', { class: 'input', type: 'number', value: 100, style: { width: '90px' } });
  const bytesIn = h('input', { class: 'input', type: 'number', value: 16, min: 1, max: 256, style: { width: '80px' } });
  const pwLen = h('input', { class: 'input', type: 'number', value: 20, min: 6, max: 64, style: { width: '80px' } });

  const gen = (label, icon, fn, extra = []) => h('div', { class: 'row wrap', style: { gap: '8px' } }, btn(label, { icon, onclick: fn }), ...extra);
  win.body.append(h('div', { class: 'pane pad col', style: { gap: '14px' } },
    h('div', { class: 'card col' },
      h('div', { class: 'row' }, h('h3', { class: 'grow', style: { margin: 0 } }, '1 · Entropy source'), h('span', { class: 'dim' }, 'Von Neumann debiasing'), switchEl(debias, (v) => { debias = v; renderInfo(); })),
      h('div', { class: 'dim', style: { fontSize: '12.5px', lineHeight: 1.5 } }, 'Each qubit is put into the superposition (|0⟩+|1⟩)/√2 with a Hadamard gate and measured. On a real QPU the outcome is fundamentally unpredictable. Debiasing removes the small bias caused by readout errors (keeps ~25% of bits).'),
      h('div', { class: 'row wrap' }, backendSel, harvestBtn), jobLine),
    h('div', { class: 'card col' }, h('h3', { style: { margin: 0 } }, '2 · Bit pool'), info, canvas),
    h('div', { class: 'card col' }, h('h3', { style: { margin: 0 } }, '3 · Generate'),
      display,
      h('div', { class: 'row', style: { justifyContent: 'center' } }, btn('Copy', { icon: 'copy', cls: 'sm', onclick: () => copyText(display.textContent) })),
      h('div', { class: 'grid2' },
        gen('Flip a coin', 'dice', () => { try { out(take(1)[0] ? 'Heads' : 'Tails'); } catch { /* pool empty */ } }),
        gen('Roll a die', 'dice', () => out(String(randInt(1, 6)))),
        gen('Integer', 'dice', () => out(String(randInt(+minIn.value, +maxIn.value))), [minIn, h('span', { class: 'dim' }, 'to'), maxIn]),
        gen('Random bytes (hex)', 'code', () => out(hexBytes(+bytesIn.value)), [bytesIn]),
        gen('Password', 'key', () => out(password(+pwLen.value)), [pwLen]),
        gen('UUID v4', 'key', () => out(uuid()))))));

  function out(text) { if (text != null) display.textContent = text; renderInfo(); }

  function take(n) {
    if (pool.length < n) { errToast(new Error(`Not enough quantum bits in the pool (${pool.length} left, ${n} needed). Harvest more entropy.`), 'Pool empty'); throw new Error('pool'); }
    return pool.splice(0, n);
  }
  function randInt(lo, hi) {
    try {
      if (hi < lo) [lo, hi] = [hi, lo];
      const range = hi - lo + 1;
      const bits = Math.max(1, Math.ceil(Math.log2(range)));
      for (let tries = 0; tries < 64; tries++) {
        const v = parseInt(take(bits).join(''), 2);
        if (v < range) return lo + v; // rejection sampling: no modulo bias
      }
      return null;
    } catch { return null; }
  }
  function hexBytes(n) {
    try { const b = take(n * 8); let s = ''; for (let i = 0; i < n; i++) s += parseInt(b.slice(i * 8, i * 8 + 8).join(''), 2).toString(16).padStart(2, '0'); return s; } catch { return null; }
  }
  function password(n) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_=+?';
    let s = '';
    for (let i = 0; i < n; i++) { const k = randInt(0, chars.length - 1); if (k === null) return null; s += chars[k]; }
    return s;
  }
  function uuid() {
    const hx = hexBytes(16);
    if (!hx) return null;
    const a = hx.split('');
    a[12] = '4';
    a[16] = '89ab'[parseInt(a[16], 16) & 3];
    const s = a.join('');
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
  }

  function renderInfo() {
    const ones = pool.reduce((a, b) => a + b, 0);
    info.innerHTML = '';
    info.append(h('span', null, h('b', null, pool.length.toLocaleString()), ' bits available'),
      h('span', null, 'ones: ', h('b', null, pool.length ? `${(100 * ones / pool.length).toFixed(2)}%` : '—')),
      h('span', null, 'source: ', h('b', null, source || 'none yet')));
    const ctx = canvas.getContext('2d');
    const W = 600, H = 120;
    const img = ctx.createImageData(W, H);
    const acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#22d3ee';
    const m = acc.match(/#(..)(..)(..)/);
    const [r, g2, b] = m ? m.slice(1).map(x => parseInt(x, 16)) : [34, 211, 238];
    for (let i = 0; i < W * H; i++) {
      const bit = pool[i % Math.max(1, pool.length)];
      const on = pool.length && bit;
      img.data[i * 4] = on ? r : 12; img.data[i * 4 + 1] = on ? g2 : 16; img.data[i * 4 + 2] = on ? b : 32; img.data[i * 4 + 3] = pool.length && i < pool.length ? 255 : 60;
    }
    ctx.putImageData(img, 0, 0);
  }

  async function harvest() {
    if (harvesting) return;
    const backend = backendSel.value;
    const qpu = backend !== 'simulator';
    const nq = qpu ? 100 : 24;
    const shots = qpu ? 100 : 400;
    const qasm = `OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[${nq}];\ncreg c[${nq}];\nh q;\nmeasure q -> c;\n`;
    harvesting = true; harvestBtn.disabled = true;
    const job = await submitJob({ qasm, backend, shots, name: 'qrng-harvest', source: 'qrng', memory: true });
    if (!job) { harvesting = false; harvestBtn.disabled = false; return; }
    const draw = (j) => { jobLine.innerHTML = ''; jobLine.append(pill(j.status), h('span', { class: 'dim' }, `${j.backend_name} · ${nq} qubits × ${shots} shots = ${(nq * shots).toLocaleString()} raw bits`), j.queue_position ? h('span', { class: 'dim' }, `queue #${j.queue_position}`) : null, j.status !== 'DONE' && j.status !== 'ERROR' ? h('div', { class: 'spinner sm' }) : null); };
    draw(job);
    const j = await waitJob(job.id, draw);
    harvesting = false; harvestBtn.disabled = false;
    if (!j) return;
    draw(j);
    if (j.status !== 'DONE') { if (j.error) errToast(new Error(j.error), 'Harvest failed'); return; }
    let raw = [];
    for (const s of j.results[0].memory || []) for (const ch of s) raw.push(ch === '1' ? 1 : 0);
    if (debias) {
      const outBits = [];
      for (let i = 0; i + 1 < raw.length; i += 2) if (raw[i] !== raw[i + 1]) outBits.push(raw[i]);
      raw = outBits;
    }
    pool = pool.concat(raw);
    source = `${j.backend_name}${j.ibm_job_id ? ` (IBM job ${j.ibm_job_id.slice(0, 10)}…)` : ''}`;
    renderInfo();
    out(hexBytes(8));
  }

  renderInfo();
  win.on('close', () => backendSel._dispose && backendSel._dispose());
}
