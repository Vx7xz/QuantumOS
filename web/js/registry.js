// Application registry and file associations.
export const APPS = [
  { id: 'explorer', name: 'File Explorer', icon: 'explorer', w: 960, h: 600, desktop: true, desc: 'Browse circuits, results and documents' },
  { id: 'composer', name: 'Quantum Composer', icon: 'composer', w: 1260, h: 800, desktop: true, desc: 'Drag-and-drop circuit builder with live simulation' },
  { id: 'devices', name: 'QPU Devices', icon: 'devices', w: 1220, h: 780, desktop: true, single: true, desc: 'Real IBM quantum processors, calibration and topology' },
  { id: 'jobs', name: 'Job Monitor', icon: 'jobs', w: 1200, h: 740, desktop: true, single: true, desc: 'Track simulator and QPU jobs, view results' },
  { id: 'terminal', name: 'Terminal', icon: 'terminal', w: 900, h: 560, desktop: true, desc: 'qsh command shell' },
  { id: 'editor', name: 'QASM Studio', icon: 'editor', w: 1000, h: 720, desktop: true, desc: 'OpenQASM 2/3 editor with run and validate' },
  { id: 'algorithms', name: 'Algorithm Lab', icon: 'algorithms', w: 1180, h: 780, desktop: true, single: true, desc: 'Grover, QFT, teleportation and more' },
  { id: 'qrng', name: 'Quantum RNG', icon: 'qrng', w: 860, h: 740, desktop: true, single: true, desc: 'True random numbers from a quantum computer' },
  { id: 'bloch', name: 'Bloch Sphere', icon: 'bloch', w: 1020, h: 700, desktop: true, desc: 'Visualise and measure single-qubit states' },
  { id: 'lab', name: 'Qiskit Lab', icon: 'lab', w: 980, h: 740, desktop: true, desc: 'Python notebook with Qiskit and your IBM account' },
  { id: 'taskmgr', name: 'Task Manager', icon: 'taskmgr', w: 940, h: 660, single: true, desc: 'Processes, performance, quantum usage' },
  { id: 'settings', name: 'Settings', icon: 'settings', w: 1000, h: 700, desktop: true, single: true, desc: 'IBM account, defaults, personalisation' },
  { id: 'welcome', name: 'Welcome', icon: 'welcome', w: 900, h: 660, single: true, desc: 'Get started with QuantumOS' },
];

export const appById = (id) => APPS.find(a => a.id === id || a.aliases?.includes(id));

const ALIASES = { notepad: 'editor', files: 'explorer', fileexplorer: 'explorer', qpu: 'devices', backends: 'devices', monitor: 'jobs', shell: 'terminal', cmd: 'terminal', qasm: 'editor', python: 'lab', jupyter: 'lab', rng: 'qrng', taskmanager: 'taskmgr', about: 'welcome', algos: 'algorithms' };
export const resolveApp = (name) => appById(ALIASES[name?.toLowerCase()] || name?.toLowerCase());

export function appForFile(path) {
  const ext = (path.split('.').pop() || '').toLowerCase();
  if (ext === 'qc') return 'composer';
  return 'editor';
}

export const loaders = {
  explorer: () => import('./apps/explorer.js'),
  composer: () => import('./apps/composer.js'),
  devices: () => import('./apps/devices.js'),
  jobs: () => import('./apps/jobs.js'),
  terminal: () => import('./apps/terminal.js'),
  editor: () => import('./apps/editor.js'),
  algorithms: () => import('./apps/algorithms.js'),
  qrng: () => import('./apps/qrng.js'),
  bloch: () => import('./apps/bloch.js'),
  lab: () => import('./apps/lab.js'),
  taskmgr: () => import('./apps/taskmgr.js'),
  settings: () => import('./apps/settings.js'),
  welcome: () => import('./apps/welcome.js'),
};
