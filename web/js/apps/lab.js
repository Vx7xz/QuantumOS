// Qiskit Lab: notebook-style Python console running in the QuantumOS kernel.
import { api } from '../api.js';
import { btn, errToast, fileDialog, h, toast } from '../ui.js';

const STARTER = [
  '# Qiskit Lab — Python with Qiskit preloaded.\n# Helpers: qos.run(qc, backend, shots), qos.wait(job_id), qos.backends(), qos.service()\nqc = QuantumCircuit(2)\nqc.h(0)\nqc.cx(0, 1)\nqc.measure_all()\nqc',
  "job_id = qos.run(qc, backend='simulator', shots=1000)\nqos.wait(job_id)",
  "# Your real IBM quantum processors\nqos.backends()",
];

export default function lab(win, args) {
  const sid = 'lab-' + Math.random().toString(36).slice(2, 8);
  let count = 0;
  const cells = h('div', { class: 'col', style: { gap: '10px' } });
  const tb = h('div', { class: 'toolbar' },
    btn('Add cell', { icon: 'plus', cls: 'ghost', onclick: () => addCell('', true) }),
    btn('Run all', { icon: 'play', cls: 'ghost', onclick: () => runAll() }),
    btn('Restart kernel', { icon: 'restart', cls: 'ghost', onclick: async () => { await api.post('/api/lab/reset', { session: sid }); count = 0; toast('Kernel restarted', 'All variables cleared.', 'info', { record: false }); } }),
    h('div', { class: 'sep' }),
    btn('Open .py', { icon: 'open', cls: 'ghost', onclick: () => openPy() }),
    btn('Save as .py', { icon: 'save', cls: 'ghost', onclick: () => savePy() }),
    h('span', { class: 'spacer' }), h('span', { class: 'faint', style: { fontSize: '12px' } }, 'Shift+Enter runs a cell · Ctrl+Enter runs in place'));
  win.body.append(tb, h('div', { class: 'pane pad' }, cells));

  function autosize(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }

  function addCell(code = '', focus = false, after = null) {
    const ta = h('textarea', { spellcheck: 'false', rows: 1 });
    ta.value = code;
    const label = h('span', null, 'In [ ]:');
    const outEl = h('div', { class: 'lc-out hidden' });
    const cell = h('div', { class: 'lab-cell' },
      h('div', { class: 'lc-head' }, label, h('span', { class: 'spacer' }),
        btn('', { icon: 'play', cls: 'sm ghost', title: 'Run cell', onclick: () => run() }),
        btn('', { icon: 'trash', cls: 'sm ghost', title: 'Delete cell', onclick: () => cell.remove() })),
      ta, outEl);
    const run = async (advance = false) => {
      label.textContent = 'In [*]:';
      outEl.classList.remove('hidden', 'err');
      outEl.textContent = '…';
      try {
        const r = await api.post('/api/lab/exec', { session: sid, code: ta.value });
        label.textContent = `In [${++count}]:`;
        const parts = [];
        if (r.stdout) parts.push(r.stdout.replace(/\n$/, ''));
        if (r.result != null) parts.push(r.result);
        if (r.error) { parts.push(r.error); outEl.classList.add('err'); }
        outEl.textContent = parts.join('\n');
        outEl.classList.toggle('hidden', !parts.length);
      } catch (e) { label.textContent = 'In [!]:'; outEl.classList.add('err'); outEl.textContent = e.message; }
      if (advance) {
        const next = cell.nextElementSibling;
        if (next) next.querySelector('textarea').focus(); else addCell('', true);
      }
    };
    cell._run = run;
    ta.addEventListener('input', () => autosize(ta));
    ta.addEventListener('focus', () => { cells.querySelectorAll('.lab-cell').forEach(c => c.classList.remove('active')); cell.classList.add('active'); });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.shiftKey || e.ctrlKey)) { e.preventDefault(); run(e.shiftKey); }
      if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '    '); }
    });
    if (after) after.after(cell); else cells.append(cell);
    requestAnimationFrame(() => autosize(ta));
    if (focus) ta.focus();
    return cell;
  }

  async function runAll() { for (const c of cells.querySelectorAll('.lab-cell')) await c._run(false); }

  async function openPy(path) {
    path = path || await fileDialog({ mode: 'open', start: '/Lab', exts: ['py', 'txt'] });
    if (!path) return;
    try {
      const text = await api.fs.read(path);
      cells.innerHTML = '';
      const chunks = text.split(/\n# %%.*\n/);
      chunks.forEach(c => addCell(c.trim()));
      win.setTitle(`${path.split('/').pop()} — Qiskit Lab`);
    } catch (e) { errToast(e); }
  }
  async function savePy() {
    const p = await fileDialog({ mode: 'save', start: '/Lab', name: 'notebook.py', exts: ['py'] });
    if (!p) return;
    const code = [...cells.querySelectorAll('textarea')].map(t => t.value).join('\n\n# %%\n');
    try { await api.fs.write(p, code + '\n'); toast('Saved', p, 'success', { record: false }); } catch (e) { errToast(e); }
  }

  win.on('close', () => api.post('/api/lab/reset', { session: sid }).catch(() => {}));
  if (args?.[0]) openPy(args[0]);
  else STARTER.forEach((c, i) => addCell(c, i === 0));
}
