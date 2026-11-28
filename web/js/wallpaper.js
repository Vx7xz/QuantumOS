// Desktop wallpapers. "quantum-field" is an animated canvas of entangled particles.
let raf = null;
let running = false;

export const WALLPAPERS = [
  { id: 'quantum-field', name: 'Quantum Field', preview: 'radial-gradient(circle at 30% 30%, #1e3a8a, #070b16 70%)' },
  { id: 'aurora', name: 'Aurora', preview: 'linear-gradient(135deg, #3b1d7a, #0e7490)' },
  { id: 'nebula', name: 'Nebula', preview: 'linear-gradient(135deg, #0e7490, #9d174d)' },
  { id: 'midnight', name: 'Midnight', preview: 'linear-gradient(160deg, #0b1228, #120a24)' },
  { id: 'dawn', name: 'Dawn', preview: 'linear-gradient(160deg, #c7d2fe, #a5f3fc)' },
];

export function setWallpaper(id, accent = '#22d3ee') {
  const host = document.getElementById('wallpaper');
  stop();
  host.className = '';
  host.innerHTML = '';
  if (id !== 'quantum-field') { host.classList.add('wp-' + id); return; }
  const c = document.createElement('canvas');
  host.append(c);
  field(c, accent);
}

function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = null; }

function field(canvas, accent) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, 1.5);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  addEventListener('resize', resize);
  const N = Math.round(Math.min(90, (W * H) / 22000));
  const P = Array.from({ length: N }, (_, i) => ({
    x: Math.random() * W, y: Math.random() * H,
    vx: (Math.random() - 0.5) * 0.18, vy: (Math.random() - 0.5) * 0.18,
    r: 1 + Math.random() * 1.8, ph: Math.random() * Math.PI * 2, hue: i % 3,
  }));
  // entangled pairs pulse together
  const pairs = [];
  for (let i = 0; i + 1 < N; i += 7) pairs.push([i, i + 1]);
  const cols = [accent, '#a78bfa', '#60a5fa'];
  running = true;
  let last = 0;
  const draw = (t) => {
    if (!running) return;
    raf = requestAnimationFrame(draw);
    if (document.hidden || t - last < 33) return;
    last = t;
    const g = ctx.createRadialGradient(W * 0.3, H * 0.25, 0, W * 0.3, H * 0.25, Math.max(W, H));
    g.addColorStop(0, '#13204a'); g.addColorStop(0.45, '#0a1024'); g.addColorStop(1, '#05070f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const g2 = ctx.createRadialGradient(W * 0.8, H * 0.8, 0, W * 0.8, H * 0.8, Math.max(W, H) * 0.6);
    g2.addColorStop(0, 'rgba(124,58,237,0.22)'); g2.addColorStop(1, 'rgba(124,58,237,0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
    for (const p of P) {
      p.x += p.vx; p.y += p.vy; p.ph += 0.02;
      if (p.x < -10) p.x = W + 10; if (p.x > W + 10) p.x = -10;
      if (p.y < -10) p.y = H + 10; if (p.y > H + 10) p.y = -10;
    }
    ctx.lineWidth = 1;
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const a = P[i], b = P[j];
        const dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy;
        if (d2 < 140 * 140) {
          ctx.strokeStyle = `rgba(120,170,255,${0.10 * (1 - Math.sqrt(d2) / 140)})`;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
    }
    for (const [i, j] of pairs) {
      const a = P[i], b = P[j];
      const s = 0.5 + 0.5 * Math.sin(t / 900 + i);
      ctx.strokeStyle = `rgba(167,139,250,${0.08 + 0.18 * s})`;
      ctx.setLineDash([3, 6]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const p of P) {
      const s = 0.6 + 0.4 * Math.sin(p.ph);
      ctx.fillStyle = cols[p.hue];
      ctx.globalAlpha = 0.35 + 0.5 * s;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.8 + 0.4 * s), 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.08 * s;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  };
  raf = requestAnimationFrame(draw);
}
