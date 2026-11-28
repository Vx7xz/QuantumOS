// QuantumOS icon set: colorful app tiles + monochrome UI glyphs (inline SVG).
let uid = 0;

const APP = {
  logo: { c: ['#22d3ee', '#a78bfa'], g: `<circle cx="24" cy="24" r="9.5" fill="none" stroke="#fff" stroke-width="3"/><path d="M29 29l7 7" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><ellipse cx="24" cy="24" rx="16" ry="6" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.6" transform="rotate(-30 24 24)"/><circle cx="24" cy="24" r="2.6" fill="#fff"/>` },
  explorer: { c: ['#fbbf24', '#f97316'], g: `<path d="M9 15a3 3 0 0 1 3-3h8l3 3h13a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3z" fill="#fff" fill-opacity=".95"/><path d="M9 20h30" stroke="#f59e0b" stroke-width="2"/>` },
  composer: { c: ['#06b6d4', '#2563eb'], g: `<path d="M8 16h32M8 24h32M8 32h32" stroke="#fff" stroke-opacity=".7" stroke-width="2"/><rect x="11" y="11" width="10" height="10" rx="2" fill="#fff"/><text x="16" y="19.3" font-size="8" font-weight="800" text-anchor="middle" fill="#2563eb" font-family="Segoe UI,sans-serif">H</text><path d="M29 16v16" stroke="#fff" stroke-width="2.4"/><circle cx="29" cy="16" r="3" fill="#fff"/><circle cx="29" cy="32" r="5" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M29 27v10M24 32h10" stroke="#fff" stroke-width="2"/>` },
  devices: { c: ['#8b5cf6', '#4f46e5'], g: `<rect x="14" y="14" width="20" height="20" rx="3" fill="#fff"/><g stroke="#fff" stroke-width="2.2" stroke-linecap="round"><path d="M19 9v5M24 9v5M29 9v5M19 34v5M24 34v5M29 34v5M9 19h5M9 24h5M9 29h5M34 19h5M34 24h5M34 29h5"/></g><circle cx="24" cy="24" r="4.5" fill="#7c3aed"/><circle cx="24" cy="24" r="1.8" fill="#fff"/>` },
  jobs: { c: ['#10b981', '#0e7490'], g: `<rect x="10" y="11" width="28" height="26" rx="3" fill="#fff"/><path d="M15 30l5-7 5 4 7-10" fill="none" stroke="#0d9488" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="32" cy="17" r="2.4" fill="#0d9488"/>` },
  terminal: { c: ['#334155', '#0f172a'], g: `<path d="M13 17l7 7-7 7" fill="none" stroke="#22d3ee" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M23 32h12" stroke="#fff" stroke-width="3" stroke-linecap="round"/>` },
  editor: { c: ['#ec4899', '#8b5cf6'], g: `<path d="M18 15l-8 9 8 9M30 15l8 9-8 9" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M26 12l-4 24" stroke="#fff" stroke-opacity=".7" stroke-width="2.4" stroke-linecap="round"/>` },
  notepad: { c: ['#60a5fa', '#3b82f6'], g: `<rect x="13" y="9" width="22" height="30" rx="3" fill="#fff"/><path d="M17 17h14M17 22h14M17 27h10" stroke="#3b82f6" stroke-width="2" stroke-linecap="round"/>` },
  algorithms: { c: ['#f59e0b', '#db2777'], g: `<circle cx="24" cy="24" r="3.4" fill="#fff"/><g fill="none" stroke="#fff" stroke-width="2.2"><ellipse cx="24" cy="24" rx="14" ry="5.5"/><ellipse cx="24" cy="24" rx="14" ry="5.5" transform="rotate(60 24 24)"/><ellipse cx="24" cy="24" rx="14" ry="5.5" transform="rotate(120 24 24)"/></g>` },
  qrng: { c: ['#f43f5e', '#9333ea'], g: `<rect x="11" y="11" width="26" height="26" rx="6" fill="#fff" transform="rotate(8 24 24)"/><g fill="#be185d"><circle cx="18" cy="18" r="2.6"/><circle cx="30" cy="18" r="2.6"/><circle cx="24" cy="24" r="2.6"/><circle cx="18" cy="30" r="2.6"/><circle cx="30" cy="30" r="2.6"/></g>` },
  bloch: { c: ['#0ea5e9', '#6366f1'], g: `<circle cx="24" cy="24" r="13" fill="none" stroke="#fff" stroke-width="2.4"/><ellipse cx="24" cy="24" rx="13" ry="4.5" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.6"/><path d="M24 24l7-9" stroke="#fde047" stroke-width="2.6" stroke-linecap="round"/><circle cx="31" cy="15" r="2.6" fill="#fde047"/><circle cx="24" cy="24" r="1.8" fill="#fff"/>` },
  lab: { c: ['#22c55e', '#0891b2'], g: `<path d="M20 10h8M21 10v10l-9 15a2.5 2.5 0 0 0 2.2 3.8h19.6A2.5 2.5 0 0 0 36 35l-9-15V10" fill="#fff" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/><path d="M15.5 30h17l2.6 4.5H13z" fill="#16a34a"/><circle cx="21" cy="26" r="1.6" fill="#16a34a"/><circle cx="26" cy="23" r="1.2" fill="#16a34a"/>` },
  taskmgr: { c: ['#14b8a6', '#2563eb'], g: `<rect x="10" y="11" width="28" height="26" rx="3" fill="#fff"/><path d="M13 27h6l3-8 4 13 3-9 2 4h5" fill="none" stroke="#0f766e" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` },
  settings: { c: ['#64748b', '#334155'], g: `<path fill="#fff" d="M24 14.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19zm0 5.2a4.3 4.3 0 1 1 0 8.6 4.3 4.3 0 0 1 0-8.6z"/><g stroke="#fff" stroke-width="4.2" stroke-linecap="round"><path d="M24 9v3.5M24 35.5V39M9 24h3.5M35.5 24H39M13.4 13.4l2.5 2.5M32.1 32.1l2.5 2.5M13.4 34.6l2.5-2.5M32.1 15.9l2.5-2.5"/></g>` },
  welcome: { c: ['#22d3ee', '#a78bfa'], g: `<circle cx="24" cy="24" r="13" fill="#fff"/><path d="M24 22v9" stroke="#7c3aed" stroke-width="3.2" stroke-linecap="round"/><circle cx="24" cy="17.2" r="2" fill="#7c3aed"/>` },
  trash: { c: ['#94a3b8', '#475569'], g: `<path d="M15 16h18l-1.6 20a2 2 0 0 1-2 1.8H18.6a2 2 0 0 1-2-1.8z" fill="#fff"/><path d="M12 15h24M20 15v-3h8v3" stroke="#fff" stroke-width="2.4" stroke-linecap="round" fill="none"/>` },
  results: { c: ['#a855f7', '#ec4899'], g: `<g fill="#fff"><rect x="12" y="26" width="5" height="11" rx="1"/><rect x="19.5" y="15" width="5" height="22" rx="1"/><rect x="27" y="21" width="5" height="16" rx="1"/><rect x="34" y="31" width="3" height="6" rx="1"/></g>` },
};

const FILE = {
  folder: `<svg viewBox="0 0 48 48"><path d="M5 12a4 4 0 0 1 4-4h10l4 4h16a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill="#f59e0b"/><path d="M5 18h38v18a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill="#fbbf24"/></svg>`,
  trashdir: `<svg viewBox="0 0 48 48"><path d="M13 14h22l-2 26a3 3 0 0 1-3 2.7H18a3 3 0 0 1-3-2.7z" fill="#94a3b8"/><path d="M9 13h30M19 13V9h10v4" stroke="#64748b" stroke-width="3" stroke-linecap="round" fill="none"/></svg>`,
};

function fileGlyph(ext) {
  const map = {
    qasm: ['#06b6d4', 'QASM'], qc: ['#2563eb', 'QC'], json: ['#eab308', '{ }'], py: ['#22c55e', 'PY'],
    txt: ['#94a3b8', 'TXT'], md: ['#94a3b8', 'MD'], csv: ['#10b981', 'CSV'], png: ['#ec4899', 'IMG'], jpg: ['#ec4899', 'IMG'], svg: ['#ec4899', 'SVG'],
  };
  const [c, t] = map[ext] || ['#64748b', (ext || '').toUpperCase().slice(0, 4) || 'FILE'];
  return `<svg viewBox="0 0 48 48"><path d="M12 5h17l10 10v26a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z" fill="#e2e8f0"/><path d="M29 5v8a2 2 0 0 0 2 2h8" fill="#cbd5e1"/><rect x="6" y="26" width="30" height="12" rx="2.5" fill="${c}"/><text x="21" y="35" font-size="${t.length > 3 ? 7 : 8}" font-weight="800" text-anchor="middle" fill="#fff" font-family="Segoe UI,sans-serif">${t}</text></svg>`;
}

export function appIcon(name, cls = 'app-ic') {
  const a = APP[name] || APP.logo;
  const id = `ig${++uid}`;
  return `<svg class="${cls}" viewBox="0 0 48 48"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a.c[0]}"/><stop offset="1" stop-color="${a.c[1]}"/></linearGradient></defs><rect x="2" y="2" width="44" height="44" rx="11" fill="url(#${id})"/><rect x="2" y="2" width="44" height="22" rx="11" fill="#fff" fill-opacity=".08"/>${a.g}</svg>`;
}

export function logo(cls = '') {
  return `<svg class="${cls}" viewBox="0 0 64 64"><defs><linearGradient id="lg${++uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#a78bfa"/></linearGradient></defs><g fill="none" stroke="url(#lg${uid})" stroke-width="3"><circle cx="32" cy="32" r="14"/><ellipse cx="32" cy="32" rx="28" ry="10" transform="rotate(-30 32 32)" stroke-opacity=".75"/><ellipse cx="32" cy="32" rx="28" ry="10" transform="rotate(30 32 32)" stroke-opacity=".45"/><path d="M40 40l10 10" stroke-width="5" stroke-linecap="round"/></g><circle cx="32" cy="32" r="4" fill="#fff"/></svg>`;
}

export function fileIcon(entry) {
  if (entry.type === 'dir') return entry.path === '/Trash' ? FILE.trashdir : FILE.folder;
  return fileGlyph(entry.ext);
}

const UI = {
  close: '<path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.2"/>',
  max: '<rect x="1.5" y="1.5" width="9" height="9" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.1"/>',
  restore: '<rect x="1.5" y="3.5" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M3.5 3.5V2.6c0-.6.5-1.1 1.1-1.1h4.8c.6 0 1.1.5 1.1 1.1v4.8c0 .6-.5 1.1-1.1 1.1h-.9" fill="none" stroke="currentColor" stroke-width="1.1"/>',
  min: '<path d="M1.5 6h9" stroke="currentColor" stroke-width="1.2"/>',
};
export function winGlyph(name) {
  return `<svg viewBox="0 0 12 12">${UI[name]}</svg>`;
}

// 24x24 stroke glyphs
const G = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  power: '<path d="M12 3v8"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 3.5V8h4.5"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20.5V16h-4.5"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  trash: '<path d="M4.5 7h15M10 7V4.5h4V7M6.5 7l1 13h9l1-13"/>',
  folder: '<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  file: '<path d="M7 3.5h7l4.5 4.5v12.5H7z"/><path d="M14 3.5V8h4.5"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  open: '<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1"/><path d="M3.5 19.5l3-8h15l-3 8z"/>',
  undo: '<path d="M8 8.5H4.5V5"/><path d="M4.7 8.3A8 8 0 1 1 6 16"/>',
  redo: '<path d="M16 8.5h3.5V5"/><path d="M19.3 8.3A8 8 0 1 0 18 16"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  fwd: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4.5" cy="6" r=".8" fill="currentColor"/><circle cx="4.5" cy="12" r=".8" fill="currentColor"/><circle cx="4.5" cy="18" r=".8" fill="currentColor"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4.5 15v4.5h15V15"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4.5 15v4.5h15V15"/>',
  edit: '<path d="M14.5 5.5l4 4L8 20H4v-4z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.8" r=".9" fill="currentColor"/>',
  warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r=".9" fill="currentColor"/>',
  error: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
  success: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  chip: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5"/>',
  cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.5 3.8 3.8 0 0 1-.4 7.5z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  restart: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/>',
  fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  desktop: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="1.5"/><path d="M9 20h6M12 16v4"/>',
  home: '<path d="M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z"/>',
  doc: '<path d="M7 3.5h7l4.5 4.5v12.5H7z"/><path d="M10 12h6M10 15.5h6"/>',
  star: '<path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/>',
  zap: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>',
  code: '<path d="M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5"/>',
  wand: '<path d="M4 20L15 9M14 5l1-2 1 2 2 1-2 1-1 2-1-2-2-1zM19 11l.6-1.2L21 9.2l-1.4-.6L19 7.4l-.6 1.2-1.2.6 1.2.6z"/>',
  chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
  palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.5-1-2.6 0-1 .8-1.7 1.8-1.7h2.2a3.7 3.7 0 0 0 3.7-3.7c0-4.2-3.8-7.3-8.5-7.3z"/><circle cx="8" cy="11" r="1.1" fill="currentColor"/><circle cx="11" cy="7.5" r="1.1" fill="currentColor"/><circle cx="15.5" cy="8" r="1.1" fill="currentColor"/>',
  user: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2.5 2.5M14 9l2 2"/>',
  disk: '<ellipse cx="12" cy="6.5" rx="7.5" ry="3"/><path d="M4.5 6.5v11c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-11"/><path d="M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3"/>',
  sliders: '<path d="M5 6h9M18 6h1M5 12h3M12 12h7M5 18h11M20 18h-1"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  atom: '<circle cx="12" cy="12" r="1.6" fill="currentColor"/><ellipse cx="12" cy="12" rx="9" ry="3.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  dice: '<rect x="4.5" y="4.5" width="15" height="15" rx="3"/><circle cx="9" cy="9" r="1" fill="currentColor"/><circle cx="15" cy="15" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
};

export function glyph(name, size = 16, cls = '') {
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${G[name] || G.info}</svg>`;
}
