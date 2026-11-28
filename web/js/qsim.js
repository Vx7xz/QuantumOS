// Client-side statevector simulator for live previews (Qiskit little-endian: q0 = LSB).
const S2 = Math.SQRT1_2;

function mat(name, p = []) {
  const [a = 0, b = 0, c = 0] = p;
  const cos = Math.cos, sin = Math.sin;
  switch (name) {
    case 'id': return [[1, 0], [0, 0], [0, 0], [1, 0]];
    case 'h': return [[S2, 0], [S2, 0], [S2, 0], [-S2, 0]];
    case 'x': return [[0, 0], [1, 0], [1, 0], [0, 0]];
    case 'y': return [[0, 0], [0, -1], [0, 1], [0, 0]];
    case 'z': return [[1, 0], [0, 0], [0, 0], [-1, 0]];
    case 's': return [[1, 0], [0, 0], [0, 0], [0, 1]];
    case 'sdg': return [[1, 0], [0, 0], [0, 0], [0, -1]];
    case 't': return [[1, 0], [0, 0], [0, 0], [S2, S2]];
    case 'tdg': return [[1, 0], [0, 0], [0, 0], [S2, -S2]];
    case 'sx': return [[0.5, 0.5], [0.5, -0.5], [0.5, -0.5], [0.5, 0.5]];
    case 'sxdg': return [[0.5, -0.5], [0.5, 0.5], [0.5, 0.5], [0.5, -0.5]];
    case 'rx': return [[cos(a / 2), 0], [0, -sin(a / 2)], [0, -sin(a / 2)], [cos(a / 2), 0]];
    case 'ry': return [[cos(a / 2), 0], [-sin(a / 2), 0], [sin(a / 2), 0], [cos(a / 2), 0]];
    case 'rz': return [[cos(a / 2), -sin(a / 2)], [0, 0], [0, 0], [cos(a / 2), sin(a / 2)]];
    case 'p': return [[1, 0], [0, 0], [0, 0], [cos(a), sin(a)]];
    case 'u': return [[cos(a / 2), 0], [-cos(c) * sin(a / 2), -sin(c) * sin(a / 2)], [cos(b) * sin(a / 2), sin(b) * sin(a / 2)], [cos(b + c) * cos(a / 2), sin(b + c) * cos(a / 2)]];
    default: return null;
  }
}

const BASE = { cx: 'x', cy: 'y', cz: 'z', ch: 'h', cp: 'p', crx: 'rx', cry: 'ry', crz: 'rz', ccx: 'x' };

export class StateVector {
  constructor(n) {
    this.n = n;
    this.N = 1 << n;
    this.re = new Float64Array(this.N);
    this.im = new Float64Array(this.N);
    this.re[0] = 1;
  }

  apply1(m, t, controls = []) {
    const { re, im, N } = this;
    const bit = 1 << t;
    let cmask = 0;
    for (const c of controls) cmask |= 1 << c;
    const [[ar, ai], [br, bi], [cr, ci], [dr, di]] = m;
    for (let i = 0; i < N; i++) {
      if (i & bit) continue;
      if ((i & cmask) !== cmask) continue;
      const j = i | bit;
      const xr = re[i], xi = im[i], yr = re[j], yi = im[j];
      re[i] = ar * xr - ai * xi + br * yr - bi * yi;
      im[i] = ar * xi + ai * xr + br * yi + bi * yr;
      re[j] = cr * xr - ci * xi + dr * yr - di * yi;
      im[j] = cr * xi + ci * xr + dr * yi + di * yr;
    }
  }

  swap(a, b, controls = []) {
    const { re, im, N } = this;
    const ba = 1 << a, bb = 1 << b;
    let cmask = 0;
    for (const c of controls) cmask |= 1 << c;
    for (let i = 0; i < N; i++) {
      if ((i & cmask) !== cmask) continue;
      if ((i & ba) && !(i & bb)) {
        const j = (i & ~ba) | bb;
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
  }

  // returns false if op cannot be simulated exactly in preview (measure/reset)
  op(o) {
    const g = o.g;
    if (g === 'barrier' || g === 'measure' || g === 'id') return true;
    if (g === 'reset') return false;
    if (g === 'swap') { this.swap(o.t[0], o.t[1]); return true; }
    if (g === 'cswap') { this.swap(o.t[0], o.t[1], o.c); return true; }
    const base = BASE[g] || g;
    const m = mat(base, o.p || []);
    if (!m) return true;
    this.apply1(m, o.t[0], o.c || []);
    return true;
  }

  probs() {
    const out = new Float64Array(this.N);
    for (let i = 0; i < this.N; i++) out[i] = this.re[i] ** 2 + this.im[i] ** 2;
    return out;
  }

  bloch(k) {
    const { re, im, N } = this;
    const bit = 1 << k;
    let p0 = 0, p1 = 0, cr = 0, ci = 0;
    for (let i = 0; i < N; i++) {
      if (i & bit) continue;
      const j = i | bit;
      p0 += re[i] ** 2 + im[i] ** 2;
      p1 += re[j] ** 2 + im[j] ** 2;
      // rho01 = sum a_i conj(a_j)
      cr += re[i] * re[j] + im[i] * im[j];
      ci += im[i] * re[j] - re[i] * im[j];
    }
    return { x: 2 * cr, y: -2 * ci, z: p0 - p1, p1 };
  }
}

export const MAX_PREVIEW_QUBITS = 14;

export function simulate(nq, ops) {
  if (nq > MAX_PREVIEW_QUBITS) return null;
  const sv = new StateVector(nq);
  let exact = true;
  const sorted = ops.slice().sort((a, b) => a.col - b.col || Math.min(...a.t, ...(a.c || [])) - Math.min(...b.t, ...(b.c || [])));
  for (const o of sorted) if (!sv.op(o)) exact = false;
  return { sv, exact };
}

export function stateLabel(i, n) { return i.toString(2).padStart(n, '0'); }
