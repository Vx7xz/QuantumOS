// Terminal: qsh shell connected to the QuantumOS kernel.
import { api, bus, FINAL, store } from '../api.js';
import { wm } from '../wm.js';
import { esc, h } from '../ui.js';

const ANSI = /\x1b\[([0-9;]*)m/g;
function ansiToHtml(text) {
  let out = '', last = 0, open = 0;
  text.replace(ANSI, (m, codes, idx) => {
    out += esc(text.slice(last, idx));
    last = idx + m.length;
    for (const c of codes.split(';')) {
      if (c === '0' || c === '') { out += '</span>'.repeat(open); open = 0; } else { out += `<span class="ansi-${c}">`; open++; }
    }
    return m;
  });
  out += esc(text.slice(last)) + '</span>'.repeat(open);
  return out;
}

export default function terminal(win, args) {
  let cwd = '/';
  const hist = JSON.parse(localStorageGet('qos.term.history') || '[]');
  let hi = hist.length;
  const user = (store.get('settings').user_name || 'user').toLowerCase().replace(/\s+/g, '');
  const term = h('div', { class: 'term' });
  win.body.append(term);
  const watched = new Map();

  const print = (text, cls = '') => {
    const ln = h('div', { class: 'ln ' + cls, html: ansiToHtml(text) });
    term.insertBefore(ln, promptLine);
    return ln;
  };
  const promptHtml = () => `<span class="prompt">${esc(user)}@quantumos<span style="color:#8b949e">:</span><span class="p">${esc(cwd === '/' ? '~' : '~' + cwd)}</span><span style="color:#8b949e">$</span> </span>`;
  const promptLine = h('div', { class: 'prompt-line' });
  const pr = h('span', { html: promptHtml() });
  const input = h('div', { class: 'in', contenteditable: 'true', spellcheck: 'false' });
  promptLine.append(pr, input);
  term.append(promptLine);

  const scroll = () => { term.scrollTop = term.scrollHeight; };
  const focus = () => {
    input.focus();
    const r = document.createRange(); r.selectNodeContents(input); r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  };
  term.addEventListener('mouseup', () => { if (!getSelection().toString()) focus(); });
  win.on('focus', () => setTimeout(focus, 0));

  print('\x1b[1m\x1b[36mQuantumOS qsh\x1b[0m — type \x1b[32mhelp\x1b[0m for commands, \x1b[32mqpu\x1b[0m to list quantum processors.');
  const ibm = store.get('ibm');
  print(ibm.state === 'connected' ? `\x1b[90mIBM Quantum linked (${ibm.instance}, ${ibm.plan} plan). QPUs: ${(ibm.backends || []).join(', ')}\x1b[0m` : `\x1b[33mIBM Quantum: ${ibm.state}\x1b[0m`);
  print('');

  async function exec(line) {
    print(pr.innerHTML.replace(/<[^>]+>/g, '') + line).innerHTML = promptHtml() + esc(line);
    if (line.trim()) { hist.push(line); if (hist.length > 300) hist.shift(); localStorageSet('qos.term.history', JSON.stringify(hist)); }
    hi = hist.length;
    if (line.trim() === 'exit') { win.close(); return; }
    input.contentEditable = 'false';
    try {
      const r = await api.post('/api/shell', { line, cwd });
      if (r.clear) { term.querySelectorAll('.ln').forEach(x => x.remove()); }
      if (r.output) print(r.output);
      cwd = r.cwd || cwd;
      if (r.open) handleOpen(r.open);
      if (r.watch) watch(r.watch);
    } catch (e) {
      print(`\x1b[31m${e.message}\x1b[0m`);
    }
    pr.innerHTML = promptHtml();
    input.contentEditable = 'true';
    focus(); scroll();
  }

  function handleOpen(o) {
    if (o.power) { window.QOS.power[o.power === 'shutdown' ? 'shutdown' : 'restart'](); return; }
    if (o.file) { wm.openFile(o.file); return; }
    if (o.app) { wm.open(o.app, o.args || []).then(w => { if (!w) print(`\x1b[31mopen: unknown app '${o.app}'\x1b[0m`); }); }
  }

  function watch(id) {
    if (watched.has(id)) return;
    let lastStatus = null;
    let finished = false;
    const handle = async (job) => {
      if (finished || job.status === lastStatus) return;
      lastStatus = job.status;
      const col = { DONE: 32, ERROR: 31, CANCELLED: 90, RUNNING: 33 }[job.status] || 36;
      print(`\x1b[90m[job ${id}]\x1b[0m \x1b[${col}m${job.status}\x1b[0m${job.queue_position ? ` (queue position ${job.queue_position})` : ''}${job.backend_name ? ` on ${job.backend_name}` : ''}`);
      if (FINAL.has(job.status)) {
        finished = true;
        off(); watched.delete(id);
        if (job.status === 'DONE') {
          const r = await api.post('/api/shell', { line: `result ${id}`, cwd });
          print(r.output);
        } else if (job.error) print(`\x1b[31m${job.error}\x1b[0m`);
      }
      scroll();
    };
    const off = bus.on('job', (e) => { if (e.job.id === id) handle(e.job); });
    watched.set(id, off);
    api.job(id).then(handle).catch(() => {});
  }

  input.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const line = input.textContent;
      input.textContent = '';
      await exec(line);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (hi > 0) { hi--; input.textContent = hist[hi]; focus(); }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (hi < hist.length - 1) { hi++; input.textContent = hist[hi]; } else { hi = hist.length; input.textContent = ''; }
      focus();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const line = input.textContent;
      try {
        const { matches } = await api.post('/api/shell/complete', { line, cwd });
        if (matches.length === 1) {
          const parts = line.split(' ');
          parts[parts.length - 1] = matches[0];
          input.textContent = parts.join(' ') + (matches[0].endsWith('/') ? '' : ' ');
          focus();
        } else if (matches.length > 1) {
          print(pr.innerHTML.replace(/<[^>]+>/g, '') + line).innerHTML = promptHtml() + esc(line);
          print(matches.join('   '));
          const common = matches.reduce((a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i); });
          const parts = line.split(' ');
          if (common.length > parts[parts.length - 1].length) { parts[parts.length - 1] = common; input.textContent = parts.join(' '); }
          focus(); scroll();
        }
      } catch { /* ignore */ }
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      term.querySelectorAll('.ln').forEach(x => x.remove());
    } else if (e.key === 'c' && e.ctrlKey && !getSelection().toString()) {
      e.preventDefault();
      print(promptHtml().replace(/<[^>]+>/g, '') + input.textContent + '^C');
      input.textContent = '';
    }
  });
  // Line breaks inserted without a keydown (IME, automation, drag-drop) still execute.
  let queue = Promise.resolve();
  input.addEventListener('input', () => {
    const text = input.innerText;
    if (!/\n/.test(text)) return;
    const lines = text.split('\n');
    const rest = lines.pop();
    input.textContent = rest;
    for (const l of lines) queue = queue.then(() => exec(l));
  });
  input.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = (e.clipboardData.getData('text/plain') || '').replace(/\r?\n/g, ' ');
    document.execCommand('insertText', false, text);
  });

  win.on('close', () => watched.forEach(off => off()));
  setTimeout(focus, 50);
  const startExec = (a) => { const i = a.indexOf('--exec'); if (i >= 0 && a[i + 1]) exec(a[i + 1]); };
  if (args?.length) startExec(args);
  return { handleArgs: startExec };
}

function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }
