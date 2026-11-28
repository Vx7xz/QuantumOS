// Welcome / getting-started app.
import { store } from '../api.js';
import { appIcon, logo } from '../icons.js';
import { wm } from '../wm.js';
import { h } from '../ui.js';

export default function welcome(win) {
  const ibm = store.get('ibm');
  const feat = (icon, name, desc, app, args) => {
    const el = h('div', { class: 'feature', html: appIcon(icon) }, h('div', null, h('div', { class: 'n' }, name), h('div', { class: 'd' }, desc)));
    el.addEventListener('click', () => wm.open(app, args || []));
    return el;
  };
  win.body.append(h('div', { class: 'pane' },
    h('div', { class: 'welcome-hero', html: logo() },
      h('div', null, h('div', { style: { fontSize: '26px', fontWeight: 600 } }, 'Welcome to QuantumOS'),
        h('div', { class: 'dim', style: { marginTop: '4px', maxWidth: '560px', lineHeight: 1.5 } },
          ibm.state === 'connected'
            ? `Your desktop is linked to IBM Quantum (${ibm.plan} plan). ${ibm.backends.length} real superconducting quantum processors are ready: ${ibm.backends.join(', ')}.`
            : 'Your desktop for building and running programs on real quantum computers.'))),
    h('div', { class: 'pad col', style: { gap: '14px' } },
      h('h3', { style: { margin: 0 } }, 'Start here'),
      h('div', { class: 'grid2' },
        feat('composer', '1 · Build a circuit', 'Drag gates onto qubit wires and watch the state update live.', 'composer'),
        feat('devices', '2 · Meet the hardware', 'Explore 156-qubit IBM Heron processors, their topology and calibration.', 'devices'),
        feat('algorithms', '3 · Run famous algorithms', 'Grover, Bernstein–Vazirani, QFT, teleportation — on a QPU in one click.', 'algorithms'),
        feat('jobs', '4 · Follow your jobs', 'Every run is tracked: queue position, compiled circuit and results.', 'jobs'),
        feat('qrng', 'Quantum random numbers', 'Harvest true randomness from qubit measurements.', 'qrng'),
        feat('bloch', 'Bloch sphere', 'Rotate a qubit and measure it with state tomography on real hardware.', 'bloch'),
        feat('terminal', 'Terminal', 'Power users: qpu, run, jobs, usage, algo, transpile…', 'terminal'),
        feat('lab', 'Qiskit Lab', 'Write Python with full Qiskit and your IBM account.', 'lab')),
      h('div', { class: 'card', style: { lineHeight: 1.6 } },
        h('h3', null, 'Good to know'),
        h('ul', { style: { margin: 0, paddingLeft: '18px', color: 'var(--text-dim)' } },
          h('li', null, h('b', null, 'Simulator'), ' runs instantly on this PC. ', h('b', null, 'Noisy emulator'), ' reproduces a real QPU’s errors from today’s calibration — free.'),
          h('li', null, 'Running on a ', h('b', null, 'real QPU'), ' uses IBM Quantum time. The Open plan gives 10 minutes per month; a small circuit uses a few seconds. The tray clock icon shows what is left.'),
          h('li', null, 'Real hardware jobs may wait in a queue. You can close apps — the kernel keeps tracking jobs and notifies you.'),
          h('li', null, 'Shortcuts: Ctrl+Space opens Start, Alt+F4 closes a window, drag a window to a screen edge to snap it.'))))));
}
