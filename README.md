# QuantumOS

A Windows-style desktop operating environment for **real quantum computers**. QuantumOS runs on your PC and is linked to your **IBM Quantum** account, so every app can send circuits to IBM's superconducting quantum processors (currently `ibm_fez`, `ibm_kingston` and `ibm_marrakesh`, 156-qubit Heron r2 chips), to a noisy emulator built from their live calibration data, or to a local simulator.

> Quantum computers are not general-purpose machines you can install an OS on: they are reached as cloud services through a classical computer. QuantumOS is the operating environment around that: a kernel that owns the IBM connection, schedules and tracks quantum jobs, and stores your files, plus a full desktop shell (windows, taskbar, start menu, notifications) with quantum apps on top.

## Start

Double-click **`QuantumOS.bat`**.

- The kernel starts in the background and QuantumOS opens in its own app window (Microsoft Edge or Chrome app mode, falling back to your default browser).
- Click the lock screen, then **Sign in**.
- Running `QuantumOS.bat` again while it is running just opens another window.
- Shut down from **Start → Power → Shut down**, or run `Stop QuantumOS.bat`.
- `QuantumOS (debug console).bat` runs the kernel with a visible log if something goes wrong. Background runs log to `data/kernel.log`.
- Press **F11** (or Start → Power → Full screen) for a full-screen "real OS" feel.

Address while running: <http://127.0.0.1:8642/> (local only).

## IBM Quantum account

The API key is read from `ibm api key.txt` in this folder. To use a different key, open **Settings → IBM Quantum**, paste the new key and press **Save & connect** (it is then stored in `data/config.json`). The instance is chosen automatically; you can type an instance name or CRN if you have several.

The free **Open plan** includes **10 minutes (600 s) of QPU time per month**. A small circuit uses about 2–5 s. The tray (clock icon), the desktop widget and Task Manager → Quantum show what is left. By default QuantumOS asks before any job that would use real hardware (Settings → Quantum defaults).

## Backends

| Backend | What it is | Cost |
| --- | --- | --- |
| `simulator` | Qiskit Aer, ideal (noise-free), up to 30 qubits | free, instant |
| `noisy:<qpu>` | Aer with the noise model of a real QPU from today's calibration | free, a few seconds |
| `ibm_fez`, `ibm_kingston`, `ibm_marrakesh`, `least_busy` | real IBM quantum hardware through Qiskit Runtime SamplerV2 | IBM QPU time; may queue |

Circuits are compiled for the chosen QPU automatically (Qiskit preset pass manager, optimization level from Settings), and circuits without measurements are measured automatically.

## Apps

- **Quantum Composer**: drag-and-drop circuit builder (28 gates), live statevector preview, probabilities, per-qubit Bloch spheres, amplitude table, OpenQASM export/import, templates, transpile preview, run on any backend with the ideal distribution overlaid on real results. Saves `.qc` files.
- **QPU Devices**: live status and queue of each IBM processor, plus a heavy-hex topology map coloured by T1, T2, readout error or √X error, with two-qubit gate errors on the couplers and a "best qubits right now" table.
- **Job Monitor**: every job (simulator, emulator, QPU) with status timeline, queue position, compiled-circuit stats, physical qubits used, QPU seconds, histograms, CSV/JSON export, re-run on another backend, and import of jobs from your IBM cloud account.
- **Terminal (qsh)**: shell with file commands and quantum commands (see below), live job tracking, tab completion and history.
- **QASM Studio**: OpenQASM 2/3 editor with syntax highlighting, validation with error line, circuit diagrams, QASM 3 export and run. Also the Notepad for `.txt`, `.json` and `.py` files.
- **Algorithm Lab**: Bell, GHZ, Grover (2–4 qubits), Bernstein–Vazirani, Deutsch–Jozsa, QFT, phase estimation, teleportation, superdense coding and QRNG, each with parameters, explanation, one-click run and an automatic interpretation of the results.
- **Quantum RNG**: harvests random bits from qubit measurements (100 qubits × 100 shots on a QPU), with von Neumann debiasing and generators for coins, dice, integers, hex bytes, passwords and UUIDs.
- **Bloch Sphere**: rotatable 3D Bloch sphere for one qubit, gates and rotations, and **state tomography** on the simulator or a real QPU that draws the measured vector and its fidelity.
- **Qiskit Lab**: notebook-style Python cells with Qiskit preloaded and `qos` helpers (`qos.run`, `qos.wait`, `qos.backends`, `qos.service`).
- **File Explorer**, **Task Manager** (windows, host performance, quantum usage and queues, kernel services, kernel log), **Settings** (IBM account, defaults, theme, accent colour, wallpapers, transparency, storage, about) and **Welcome**.

Desktop features: draggable and resizable windows with snapping (drag to an edge), minimise/maximise, taskbar with pinning and running indicators, start menu with search across apps, files and QPUs, notification centre with calendar, toasts when jobs finish, lock screen, desktop icons with rubber-band selection, context menus, animated wallpaper, dark and light themes.

Shortcuts: **Ctrl+Space** start menu · **Alt+F4** close window · **Ctrl+Enter** run (Composer, QASM Studio) · **Ctrl+S** save · **Ctrl+Z / Ctrl+Y** undo/redo in Composer.

## Terminal commands

```
qpu                                   list quantum processors and queues
status ibm_fez                        calibration summary of a QPU
usage                                 QPU time used / remaining
run Circuits/bell.qasm -b ibm_fez -s 1000
run Circuits/ghz5.qasm -b noisy:ibm_kingston
jobs / job <id> / result <id> [--save file] / cancel <id>
draw <file.qasm>                      text circuit diagram
transpile <file.qasm> <backend>       compile for a QPU and show ISA stats
algo grover marked=110 --run simulator
qrng 16 -b ibm_fez                    physical random number
py <python expression>                evaluate in a Qiskit Lab kernel
ls cd cat mkdir touch rm mv cp tree echo write edit open
neofetch whoami date uptime uname dmesg ps clear shutdown reboot
```

## Layout

```
QuantumOS.bat               launcher (creates .venv on first run)
server/                     kernel (Python, FastAPI)
  main.py                   HTTP + WebSocket API, security, lifecycle
  ibm.py                    IBM Quantum link: backends, calibration, usage, remote jobs
  jobs.py                   scheduler: simulator, noisy emulator, QPU submission and polling
  circuits.py               OpenQASM parsing, analysis, drawing, composer import, transpile stats
  shell.py                  qsh command interpreter
  lab.py                    Python kernels for Qiskit Lab
  vfs.py                    sandboxed home file system (data/home)
  algorithms.py             algorithm library
web/                        desktop shell (plain HTML/CSS/JavaScript, no build step)
  js/main.js, wm.js         boot, lock screen, desktop, taskbar, start menu, window manager
  js/apps/*.js              applications
data/                       created at runtime: config, job history, home directory, logs
```

## Security

- The kernel listens on `127.0.0.1` only and rejects other `Host` headers.
- Each boot generates a random session token that is embedded in the desktop page; every API call and the event WebSocket must present it, so other websites cannot drive the kernel.
- The IBM API key never leaves the kernel; apps only see a masked version.
- The file system is sandboxed to `data/home`; deleting moves files to Trash first.
- Qiskit Lab runs Python code on this PC by design (like Jupyter). Only use code you trust.
