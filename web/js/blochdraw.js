// Bloch sphere renderer (canvas, orthographic projection with yaw/pitch camera).
export function projector(cx, cy, R, yaw, pitch) {
  const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return (x, y, z) => {
    const x1 = x * cyw - y * syw;
    const y1 = x * syw + y * cyw;
    const up = z * cp + y1 * sp;
    const depth = y1 * cp - z * sp;
    return { x: cx + R * x1, y: cy - R * up, d: depth };
  };
}

function css(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function renderBloch(canvas, vec, opts = {}) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const size = opts.size || canvas.clientWidth || 140;
  if (canvas.width !== size * dpr) { canvas.width = size * dpr; canvas.height = size * dpr; canvas.style.width = size + 'px'; canvas.style.height = size + 'px'; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const R = size * 0.36, cx = size / 2, cy = size / 2;
  const yaw = opts.yaw ?? -2.0, pitch = opts.pitch ?? 0.35;
  const P = projector(cx, cy, R, yaw, pitch);
  const accent = css('--accent', '#22d3ee');
  const text = css('--text-dim', '#9aa4bf');
  const line = css('--border-strong', 'rgba(255,255,255,.2)');
  // sphere
  const grd = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R * 1.05);
  grd.addColorStop(0, 'rgba(150,180,255,0.20)');
  grd.addColorStop(1, 'rgba(60,80,140,0.06)');
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = line; ctx.lineWidth = 1.2; ctx.stroke();
  // circles: equator and two meridians
  const ring = (fn, alpha) => {
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= 96; i++) {
        const t = (i / 96) * Math.PI * 2;
        const p = P(...fn(t));
        const back = p.d > 0;
        if ((pass === 0) !== back) { started = false; continue; }
        if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      }
      ctx.setLineDash(pass === 0 ? [3, 3] : []);
      ctx.strokeStyle = line; ctx.globalAlpha = pass === 0 ? alpha * 0.6 : alpha;
      ctx.stroke();
    }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  };
  ring((t) => [Math.cos(t), Math.sin(t), 0], 1);
  ring((t) => [Math.cos(t), 0, Math.sin(t)], 0.5);
  ring((t) => [0, Math.cos(t), Math.sin(t)], 0.5);
  // axes
  ctx.lineWidth = 1;
  const axis = (a, b, label, lp) => {
    const p1 = P(...a), p2 = P(...b);
    ctx.strokeStyle = line; ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke(); ctx.globalAlpha = 1;
    if (label && opts.labels !== false) {
      const q = P(...lp);
      ctx.fillStyle = text; ctx.font = `${Math.min(15, Math.max(9, size * 0.06))}px Segoe UI, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, q.x, q.y);
    }
  };
  axis([0, 0, -1], [0, 0, 1], null);
  axis([-1, 0, 0], [1, 0, 0], null);
  axis([0, -1, 0], [0, 1, 0], null);
  if (opts.labels !== false) {
    const lab = (s, v) => { const q = P(...v); ctx.fillStyle = text; ctx.font = `${Math.min(17, Math.max(9, size * 0.065))}px Segoe UI, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s, q.x, q.y); };
    lab('|0⟩', [0, 0, 1.25]); lab('|1⟩', [0, 0, -1.25]); lab('x', [1.22, 0, 0]); lab('y', [0, 1.22, 0]);
  }
  const drawVec = (v, color, width, dashed) => {
    if (!v) return;
    const o = P(0, 0, 0), e = P(v.x, v.y, v.z);
    const len = Math.hypot(v.x, v.y, v.z);
    // shadow on equatorial plane
    const s = P(v.x, v.y, 0);
    ctx.setLineDash([2, 3]); ctx.strokeStyle = color; ctx.globalAlpha = 0.35; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(s.x, s.y); ctx.lineTo(e.x, e.y); ctx.stroke();
    ctx.globalAlpha = 1; ctx.setLineDash(dashed ? [5, 4] : []);
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(e.x, e.y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(e.x, e.y, Math.max(2.5, width * 1.6) * (len < 0.05 ? 0.6 : 1), 0, Math.PI * 2); ctx.fill();
  };
  if (opts.measured) drawVec(opts.measured, '#fbbf24', Math.max(1.6, size / 90), true);
  drawVec(vec, accent, Math.max(2, size / 70), false);
  ctx.fillStyle = text;
  ctx.beginPath(); ctx.arc(cx, cy, 1.8, 0, Math.PI * 2); ctx.fill();
}
