"""qsh - the QuantumOS command shell."""
from __future__ import annotations

import datetime as dt
import platform
import shlex
import time
from typing import Any, Callable

from . import algorithms, circuits, config, events, ibm, jobs, sysinfo, vfs

R = "\x1b[0m"
B = "\x1b[1m"
DIM = "\x1b[2m"
RED = "\x1b[31m"
GRN = "\x1b[32m"
YEL = "\x1b[33m"
BLU = "\x1b[34m"
MAG = "\x1b[35m"
CYN = "\x1b[36m"
GRY = "\x1b[90m"

COMMANDS: dict[str, tuple[Callable, str, str]] = {}


def cmd(name: str, usage: str, help_text: str, aliases: tuple[str, ...] = ()):
    def deco(fn):
        COMMANDS[name] = (fn, usage, help_text)
        for a in aliases:
            COMMANDS[a] = (fn, usage, help_text + f" (alias of {name})")
        return fn

    return deco


class Ctx:
    def __init__(self, cwd: str):
        self.cwd = cwd
        self.out: list[str] = []
        self.clear = False
        self.open: dict | None = None
        self.watch: str | None = None

    def p(self, *parts: Any) -> None:
        self.out.append(" ".join(str(x) for x in parts))


def _flags(args: list[str], spec: dict[str, Any]) -> tuple[list[str], dict[str, Any]]:
    vals = dict(spec)
    pos: list[str] = []
    i = 0
    while i < len(args):
        a = args[i]
        if a.startswith("--"):
            key = a[2:]
            if "=" in key:
                key, v = key.split("=", 1)
                vals[key] = v
            elif key in spec and isinstance(spec[key], bool):
                vals[key] = True
            elif i + 1 < len(args):
                vals[key] = args[i + 1]
                i += 1
        elif a.startswith("-") and len(a) == 2 and a[1].isalpha():
            short = {"b": "backend", "s": "shots", "n": "name", "w": "wait"}.get(a[1], a[1])
            if short in spec and isinstance(spec[short], bool):
                vals[short] = True
            elif i + 1 < len(args):
                vals[short] = args[i + 1]
                i += 1
        else:
            pos.append(a)
        i += 1
    return pos, vals


def histogram(counts: dict[str, int], width: int = 40, top: int = 16) -> list[str]:
    if not counts:
        return ["(no counts)"]
    total = sum(counts.values())
    items = sorted(counts.items(), key=lambda kv: -kv[1])[:top]
    peak = items[0][1]
    lines = []
    for k, v in items:
        bar = "█" * max(1, round(width * v / peak))
        lines.append(f"  {CYN}|{k}⟩{R} {MAG}{bar}{R} {v} {GRY}({100 * v / total:.1f}%){R}")
    if len(counts) > top:
        lines.append(f"  {GRY}... {len(counts) - top} more outcomes{R}")
    return lines


def _status_color(st: str) -> str:
    return {"DONE": GRN, "ERROR": RED, "CANCELLED": GRY, "RUNNING": YEL, "QUEUED": BLU}.get(st, CYN) + st + R


# ---------------------------------------------------------------- general
@cmd("help", "help [command]", "List commands or show help for one.", ("?",))
def c_help(ctx: Ctx, args: list[str]):
    if args:
        c = COMMANDS.get(args[0])
        if not c:
            ctx.p(f"{RED}help: unknown command '{args[0]}'{R}")
            return
        ctx.p(f"{B}{c[1]}{R}")
        ctx.p("  " + c[2])
        return
    ctx.p(f"{B}{CYN}qsh{R} - QuantumOS shell. Commands:")
    seen = set()
    groups = {
        "Files": ["ls", "cd", "pwd", "cat", "mkdir", "touch", "rm", "mv", "cp", "tree", "write", "edit"],
        "Quantum": ["qpu", "status", "usage", "run", "jobs", "job", "result", "cancel", "draw", "transpile", "algo", "qrng", "connect", "import"],
        "System": ["open", "neofetch", "whoami", "date", "uptime", "uname", "dmesg", "ps", "echo", "clear", "history", "shutdown", "reboot"],
    }
    for g, names in groups.items():
        ctx.p(f"\n {YEL}{g}{R}")
        for n in names:
            if n in COMMANDS:
                seen.add(n)
                ctx.p(f"   {GRN}{n:<10}{R} {COMMANDS[n][2]}")
    ctx.p(f"\n{GRY}Type 'help <command>' for usage. Tab completes, ↑/↓ browse history.{R}")


@cmd("clear", "clear", "Clear the screen.", ("cls",))
def c_clear(ctx: Ctx, args):
    ctx.clear = True


@cmd("echo", "echo <text> [> file]", "Print text, or write it to a file with > / >>.")
def c_echo(ctx: Ctx, args):
    if ">" in args or ">>" in args:
        op = ">>" if ">>" in args else ">"
        i = args.index(op)
        text = " ".join(args[:i]) + "\n"
        if i + 1 >= len(args):
            ctx.p(f"{RED}echo: missing file{R}")
            return
        path = vfs.norm(args[i + 1], ctx.cwd)
        if op == ">>" and vfs.exists(path):
            text = vfs.read(path) + text
        vfs.write(path, text)
        return
    ctx.p(" ".join(args))


@cmd("whoami", "whoami", "Show the current user and IBM account.")
def c_whoami(ctx: Ctx, args):
    s = config.load_settings()
    st = ibm.status()
    ctx.p(f"{s['user_name']}  {GRY}(IBM instance: {st.get('instance') or '-'}, plan: {st.get('plan') or '-'}){R}")


@cmd("date", "date", "Show date and time.")
def c_date(ctx: Ctx, args):
    ctx.p(dt.datetime.now().strftime("%A, %d %B %Y  %H:%M:%S"))


@cmd("uptime", "uptime", "Kernel uptime.")
def c_uptime(ctx: Ctx, args):
    ctx.p("up " + str(dt.timedelta(seconds=int(time.time() - config.BOOT_TIME))))


@cmd("uname", "uname [-a]", "System information.")
def c_uname(ctx: Ctx, args):
    if "-a" in args:
        ctx.p(f"{config.OS_NAME} {config.OS_VERSION} ({config.OS_CODENAME}) qkernel python-{platform.python_version()} {platform.machine()} host:{platform.node()}")
    else:
        ctx.p(config.OS_NAME)


@cmd("dmesg", "dmesg [n]", "Show kernel log.")
def c_dmesg(ctx: Ctx, args):
    n = int(args[0]) if args and args[0].isdigit() else 30
    for e in list(events.LOG)[-n:]:
        t = dt.datetime.fromtimestamp(e["ts"]).strftime("%H:%M:%S")
        col = {"error": RED, "warn": YEL}.get(e["level"], GRY)
        ctx.p(f"{GRY}[{t}]{R} {col}{e['source']:>6}{R} {e['message']}")


@cmd("neofetch", "neofetch", "Show system summary.")
def c_neofetch(ctx: Ctx, args):
    info = sysinfo.info()
    st = ibm.status()
    logo = [
        f"{CYN}      .-=====-.      {R}",
        f"{CYN}    .'  {MAG}|0⟩{CYN}    '.    {R}",
        f"{CYN}   /   {MAG}╱{CYN}  ●  {MAG}╲{CYN}   \\   {R}",
        f"{CYN}  |  {MAG}────┼────{CYN}  |  {R}",
        f"{CYN}   \\   {MAG}╲{CYN}     {MAG}╱{CYN}   /   {R}",
        f"{CYN}    '.  {MAG}|1⟩{CYN}    .'    {R}",
        f"{CYN}      '-=====-'      {R}",
        " " * 21,
    ]
    s = config.load_settings()
    lines = [
        f"{B}{CYN}{s['user_name']}{R}@{B}{CYN}quantumos{R}",
        "-" * 24,
        f"{CYN}OS{R}: {config.OS_NAME} {config.OS_VERSION} \"{config.OS_CODENAME}\"",
        f"{CYN}Kernel{R}: Qiskit {info['qiskit']} / Runtime {info['qiskit_ibm_runtime']}",
        f"{CYN}Uptime{R}: {dt.timedelta(seconds=int(info['uptime']))}",
        f"{CYN}QPU link{R}: {ibm.summary_line()}",
        f"{CYN}QPUs{R}: {', '.join(st.get('backends') or []) or '-'}",
        f"{CYN}Host{R}: {info['host']['os']} / {info['host']['cpu_count']} cores",
        f"{CYN}Memory{R}: {info['host']['mem_used_gb']:.1f} / {info['host']['mem_total_gb']:.1f} GB",
        f"{CYN}Jobs{R}: {jobs.stats()['total']} total, {jobs.stats()['active']} active",
    ]
    for i in range(max(len(logo), len(lines))):
        ctx.p((logo[i] if i < len(logo) else " " * 21) + "  " + (lines[i] if i < len(lines) else ""))


@cmd("open", "open <app|file>", "Open an app (composer, devices, jobs, explorer, ...) or a file.", ("start",))
def c_open(ctx: Ctx, args):
    if not args:
        ctx.p("usage: open <app|file>")
        return
    target = args[0]
    path = vfs.norm(target, ctx.cwd)
    if vfs.exists(path):
        ctx.open = {"file": path}
    else:
        ctx.open = {"app": target, "args": args[1:]}
    ctx.p(f"{GRY}opening {target}...{R}")


@cmd("history", "history", "Command history (kept by the terminal).")
def c_history(ctx: Ctx, args):
    ctx.p(f"{GRY}History is kept in the terminal window; use ↑/↓.{R}")


@cmd("ps", "ps", "List kernel threads and active jobs.")
def c_ps(ctx: Ctx, args):
    import threading

    ctx.p(f"{B}{'TID':>6}  {'NAME':<24} STATE{R}")
    for t in threading.enumerate():
        ctx.p(f"{(t.native_id or 0):>6}  {t.name[:24]:<24} {'daemon' if t.daemon else 'main'}")
    act = [j for j in jobs.list_jobs() if j["status"] not in jobs.FINAL]
    if act:
        ctx.p(f"\n{B}Active quantum jobs{R}")
        for j in act:
            ctx.p(f"  {j['id']}  {j['backend_name']:<18} {_status_color(j['status'])}")


@cmd("shutdown", "shutdown", "Power off QuantumOS.", ("poweroff",))
def c_shutdown(ctx: Ctx, args):
    ctx.open = {"power": "shutdown"}
    ctx.p("System is going down for power off NOW.")


@cmd("reboot", "reboot", "Restart the desktop session.")
def c_reboot(ctx: Ctx, args):
    ctx.open = {"power": "restart"}
    ctx.p("Rebooting...")


# ---------------------------------------------------------------- files
@cmd("pwd", "pwd", "Print working directory.")
def c_pwd(ctx: Ctx, args):
    ctx.p(ctx.cwd)


@cmd("cd", "cd [dir]", "Change directory.")
def c_cd(ctx: Ctx, args):
    path = vfs.norm(args[0], ctx.cwd) if args else "/"
    if not vfs.is_dir(path):
        ctx.p(f"{RED}cd: no such directory: {path}{R}")
        return
    ctx.cwd = path


@cmd("ls", "ls [-l] [dir]", "List directory contents.", ("dir",))
def c_ls(ctx: Ctx, args):
    long = "-l" in args or "-la" in args
    paths = [a for a in args if not a.startswith("-")]
    path = vfs.norm(paths[0], ctx.cwd) if paths else ctx.cwd
    items = vfs.listdir(path)
    if not items:
        ctx.p(f"{GRY}(empty){R}")
        return
    if long:
        for e in items:
            t = dt.datetime.fromtimestamp(e["modified"]).strftime("%Y-%m-%d %H:%M")
            size = "-" if e["type"] == "dir" else _human(e["size"])
            name = f"{BLU}{B}{e['name']}/{R}" if e["type"] == "dir" else _colored_name(e["name"])
            ctx.p(f"{GRY}{t}{R} {size:>8}  {name}")
    else:
        ctx.p("  ".join(f"{BLU}{B}{e['name']}/{R}" if e["type"] == "dir" else _colored_name(e["name"]) for e in items))


def _colored_name(name: str) -> str:
    if name.endswith((".qasm", ".qc")):
        return f"{MAG}{name}{R}"
    if name.endswith(".json"):
        return f"{YEL}{name}{R}"
    if name.endswith(".py"):
        return f"{GRN}{name}{R}"
    return name


def _human(n: int | None) -> str:
    if n is None:
        return "-"
    for unit in ("B", "K", "M", "G"):
        if n < 1024:
            return f"{n:.0f}{unit}" if unit == "B" else f"{n:.1f}{unit}"
        n /= 1024  # type: ignore[assignment]
    return f"{n:.1f}T"


@cmd("tree", "tree [dir]", "Show directory tree.")
def c_tree(ctx: Ctx, args):
    path = vfs.norm(args[0], ctx.cwd) if args else ctx.cwd
    ctx.p(f"{BLU}{B}{path}{R}")
    for line in vfs.tree(path):
        ctx.p(line)


@cmd("cat", "cat <file>", "Print file contents.", ("type",))
def c_cat(ctx: Ctx, args):
    if not args:
        ctx.p("usage: cat <file>")
        return
    for a in args:
        ctx.p(vfs.read(vfs.norm(a, ctx.cwd)).rstrip("\n"))


@cmd("mkdir", "mkdir <dir>", "Create directory.", ("md",))
def c_mkdir(ctx: Ctx, args):
    for a in args:
        vfs.mkdir(vfs.norm(a, ctx.cwd))


@cmd("touch", "touch <file>", "Create an empty file.")
def c_touch(ctx: Ctx, args):
    for a in args:
        p = vfs.norm(a, ctx.cwd)
        if not vfs.exists(p):
            vfs.write(p, "")


@cmd("write", "write <file> <text...>", "Write text to a file.")
def c_write(ctx: Ctx, args):
    if len(args) < 2:
        ctx.p("usage: write <file> <text...>")
        return
    vfs.write(vfs.norm(args[0], ctx.cwd), " ".join(args[1:]) + "\n")


@cmd("edit", "edit <file>", "Open a file in QASM Studio / Notepad.", ("nano", "vim", "notepad"))
def c_edit(ctx: Ctx, args):
    if not args:
        ctx.open = {"app": "editor"}
        return
    p = vfs.norm(args[0], ctx.cwd)
    if not vfs.exists(p):
        vfs.write(p, "")
    ctx.open = {"app": "editor", "args": [p]}


@cmd("rm", "rm <path>", "Move to Trash (delete permanently inside /Trash).", ("del",))
def c_rm(ctx: Ctx, args):
    for a in [x for x in args if not x.startswith("-")]:
        vfs.remove(vfs.norm(a, ctx.cwd))


@cmd("mv", "mv <src> <dst>", "Move / rename.", ("move", "ren"))
def c_mv(ctx: Ctx, args):
    if len(args) != 2:
        ctx.p("usage: mv <src> <dst>")
        return
    vfs.move(vfs.norm(args[0], ctx.cwd), vfs.norm(args[1], ctx.cwd))


@cmd("cp", "cp <src> <dst>", "Copy.", ("copy",))
def c_cp(ctx: Ctx, args):
    if len(args) != 2:
        ctx.p("usage: cp <src> <dst>")
        return
    vfs.copy(vfs.norm(args[0], ctx.cwd), vfs.norm(args[1], ctx.cwd))


# ---------------------------------------------------------------- quantum
@cmd("qpu", "qpu [--refresh]", "List quantum processors and their queues.", ("backends", "devices"))
def c_qpu(ctx: Ctx, args):
    if not ibm.connected():
        ctx.p(f"{YEL}IBM Quantum not connected ({ibm.summary_line()}). Only 'simulator' is available.{R}")
        return
    bs = ibm.list_backends(refresh="--refresh" in args)
    ctx.p(f"{B}{'BACKEND':<16}{'QUBITS':>7}  {'PROCESSOR':<11}{'STATUS':<12}{'QUEUE':>6}{R}")
    for b in bs:
        stc = f"{GRN}online{R}     " if b["operational"] else f"{RED}offline{R}    "
        ctx.p(f"{CYN}{b['name']:<16}{R}{b['num_qubits']:>7}  {b['processor']:<11}{stc} {b['pending_jobs'] if b['pending_jobs'] is not None else '?':>5}")
    ctx.p(f"{GRY}Also available: simulator (ideal), noisy:<backend> (local emulation with live calibration noise){R}")


@cmd("status", "status <backend>", "Calibration summary of a QPU.")
def c_status(ctx: Ctx, args):
    if not args:
        ctx.p(f"IBM link: {ibm.summary_line()}")
        return
    d = ibm.backend_detail(args[0])
    m = d["medians"]
    ctx.p(f"{B}{CYN}{d['name']}{R}  {d['processor']}  {d['num_qubits']} qubits  {'online' if d['operational'] else 'offline'}  queue={d['pending_jobs']}")
    ctx.p(f"  basis gates     : {', '.join(d['basis_gates'])}")
    ctx.p(f"  median T1 / T2  : {_us(m['T1'])} / {_us(m['T2'])}")
    ctx.p(f"  median readout  : {_pct(m['readout_error'])}")
    ctx.p(f"  median SX error : {_pct(m['sx_error'])}")
    ctx.p(f"  median {d['twoq_gate'] or '2q'} error : {_pct(m['twoq_error'])}")
    ctx.p(f"  last calibration: {d['last_calibration']}")


def _us(v):
    return f"{v * 1e6:.1f} µs" if isinstance(v, (int, float)) else "-"


def _pct(v):
    return f"{v * 100:.3f}%" if isinstance(v, (int, float)) else "-"


@cmd("usage", "usage", "Show IBM Quantum usage and remaining QPU time.", ("quota",))
def c_usage(ctx: Ctx, args):
    u = ibm.usage(refresh=True)
    used = u.get("usage_consumed_seconds") or 0
    lim = u.get("usage_limit_seconds")
    rem = u.get("usage_remaining_seconds")
    ctx.p(f"QPU time used : {used:.1f} s" + (f" of {lim} s" if lim else ""))
    if rem is not None:
        frac = (lim - rem) / lim if lim else 0
        bar = "█" * round(30 * frac) + "░" * (30 - round(30 * frac))
        ctx.p(f"remaining     : {GRN}{rem:.1f} s{R}  [{bar}]")
    ps = u.get("usage_period") or {}
    if ps:
        ctx.p(f"period        : {ps.get('start_time', '')[:10]} → {ps.get('end_time', '')[:10]}")


@cmd("run", "run <file.qasm> [-b backend] [-s shots] [-n name] [--memory]", "Run a circuit on simulator / noisy:<qpu> / a real QPU.")
def c_run(ctx: Ctx, args):
    s = config.load_settings()
    pos, f = _flags(args, {"backend": s.get("default_backend", "simulator"), "shots": s.get("default_shots", 1024), "name": None, "memory": False, "opt": None})
    if not pos:
        ctx.p("usage: run <file.qasm> [-b backend] [-s shots]")
        return
    path = vfs.norm(pos[0], ctx.cwd)
    src = vfs.read(path)
    job = jobs.submit(src, backend=f["backend"], shots=int(f["shots"]), name=f["name"] or path.rsplit("/", 1)[-1], source="terminal",
                      optimization_level=int(f["opt"]) if f["opt"] else None, memory=bool(f["memory"]))
    ctx.p(f"{GRN}✓{R} job {B}{job['id']}{R} submitted to {CYN}{f['backend']}{R} ({f['shots']} shots)")
    if job["kind"] == "qpu":
        ctx.p(f"{GRY}  Real quantum hardware: results arrive when the job leaves the queue. Track with 'job {job['id']}' or the Jobs app.{R}")
    ctx.watch = job["id"]


@cmd("jobs", "jobs [n]", "List recent jobs.")
def c_jobs(ctx: Ctx, args):
    n = int(args[0]) if args and args[0].isdigit() else 15
    js = jobs.list_jobs()[:n]
    if not js:
        ctx.p(f"{GRY}No jobs yet. Try: run Circuits/bell.qasm{R}")
        return
    ctx.p(f"{B}{'ID':<11}{'NAME':<22}{'BACKEND':<24}{'STATUS':<11}{'SHOTS':>6}  CREATED{R}")
    for j in js:
        t = dt.datetime.fromtimestamp(j["created"]).strftime("%m-%d %H:%M")
        ctx.p(f"{j['id']:<11}{j['name'][:21]:<22}{j['backend_name'][:23]:<24}{_status_color(j['status']):<20}{j['shots'] or '-':>6}  {t}")


@cmd("job", "job <id>", "Show job details.")
def c_job(ctx: Ctx, args):
    if not args:
        ctx.p("usage: job <id>")
        return
    j = _find_job(args[0])
    if not j:
        ctx.p(f"{RED}job: not found: {args[0]}{R}")
        return
    ctx.p(f"{B}{j['name']}{R}  ({j['id']})")
    ctx.p(f"  status   : {_status_color(j['status'])}" + (f"  queue position {j['queue_position']}" if j.get("queue_position") else ""))
    ctx.p(f"  backend  : {j['backend_name']}  [{j['kind']}]")
    ctx.p(f"  shots    : {j['shots']}   qubits: {j['num_qubits']}   depth: {j['depth']}")
    if j.get("ibm_job_id"):
        ctx.p(f"  IBM job  : {j['ibm_job_id']}")
    if j.get("transpiled"):
        t = j["transpiled"]
        ctx.p(f"  ISA      : depth {t['depth']}, {t['two_qubit_gates']} two-qubit gates, physical qubits {t.get('physical_qubits')}")
    if j.get("usage_seconds") is not None:
        ctx.p(f"  QPU time : {j['usage_seconds']} s")
    if j.get("error"):
        ctx.p(f"  {RED}error    : {j['error']}{R}")
    if j.get("results"):
        ctx.p("")
        for line in histogram(j["results"][0]["counts"]):
            ctx.p(line)


def _find_job(prefix: str) -> dict | None:
    full = jobs.get(prefix)
    if full:
        return full
    for j in jobs.list_jobs():
        if j["id"].startswith(prefix) or (j.get("ibm_job_id") or "").startswith(prefix):
            return jobs.get(j["id"])
    return None


@cmd("result", "result <id> [--save file]", "Show / save job counts.")
def c_result(ctx: Ctx, args):
    pos, f = _flags(args, {"save": None})
    j = _find_job(pos[0]) if pos else None
    if not j or not j.get("results"):
        ctx.p(f"{YEL}No results yet.{R}")
        return
    for i, r in enumerate(j["results"]):
        if len(j["results"]) > 1:
            ctx.p(f"{B}circuit {i}{R}")
        for line in histogram(r["counts"]):
            ctx.p(line)
    if f["save"]:
        import json

        p = vfs.norm(f["save"], ctx.cwd)
        vfs.write(p, json.dumps({"job": j["id"], "backend": j["backend_name"], "results": [{"counts": r["counts"]} for r in j["results"]]}, indent=2))
        ctx.p(f"{GRN}saved {p}{R}")


@cmd("cancel", "cancel <id>", "Cancel a job.", ("kill",))
def c_cancel(ctx: Ctx, args):
    j = _find_job(args[0]) if args else None
    if not j:
        ctx.p("usage: cancel <id>")
        return
    r = jobs.cancel(j["id"])
    ctx.p(f"job {j['id']}: {_status_color(r['status'])}")


@cmd("draw", "draw <file.qasm>", "Draw a circuit diagram.")
def c_draw(ctx: Ctx, args):
    if not args:
        ctx.p("usage: draw <file.qasm>")
        return
    qc = circuits.parse(vfs.read(vfs.norm(args[0], ctx.cwd)))
    ctx.p(circuits.draw(qc, fold=100))
    ctx.p(f"{GRY}qubits={qc.num_qubits} depth={qc.depth()} ops={dict(qc.count_ops())}{R}")


@cmd("transpile", "transpile <file.qasm> <backend> [--opt N]", "Compile a circuit for a QPU and show ISA stats.")
def c_transpile(ctx: Ctx, args):
    pos, f = _flags(args, {"opt": config.load_settings().get("optimization_level", 2)})
    if len(pos) < 2:
        ctx.p("usage: transpile <file.qasm> <backend>")
        return
    src = vfs.read(vfs.norm(pos[0], ctx.cwd))
    st = circuits.transpile_stats(src, ibm.get_backend(pos[1]), int(f["opt"]))
    ctx.p(f"{B}ISA circuit for {pos[1]}{R} (optimization level {f['opt']})")
    ctx.p(f"  depth {st['depth']}, size {st['size']}, two-qubit gates {st['two_qubit_gates']}")
    ctx.p(f"  gate counts: {st['ops']}")
    ctx.p(f"  physical qubits: {st['physical_qubits']}")


@cmd("algo", "algo [name] [key=value ...] [--save file] [--run backend]", "List / build library algorithms.", ("algorithms",))
def c_algo(ctx: Ctx, args):
    pos, f = _flags(args, {"save": None, "run": None, "shots": config.load_settings().get("default_shots", 1024)})
    if not pos:
        for a in algorithms.catalog():
            ctx.p(f"  {GRN}{a['id']:<11}{R} {a['name']:<26} {GRY}{a['summary']}{R}")
        ctx.p(f"\n{GRY}example: algo grover marked=110 --run simulator{R}")
        return
    aid = pos[0]
    params = dict(p.split("=", 1) for p in pos[1:] if "=" in p)
    src = algorithms.build(aid, params)
    if f["save"]:
        p = vfs.norm(f["save"], ctx.cwd)
        vfs.write(p, src)
        ctx.p(f"{GRN}saved {p}{R}")
    if f["run"]:
        job = jobs.submit(src, backend=f["run"], shots=int(f["shots"]), name=f"{aid}", source="terminal")
        ctx.p(f"{GRN}✓{R} job {B}{job['id']}{R} submitted to {CYN}{f['run']}{R}")
        ctx.watch = job["id"]
    if not f["save"] and not f["run"]:
        ctx.p(circuits.draw(circuits.parse(src), fold=100))


@cmd("qrng", "qrng [bits] [-b backend]", "Quantum random number (default: simulator).")
def c_qrng(ctx: Ctx, args):
    pos, f = _flags(args, {"backend": "simulator"})
    bits = int(pos[0]) if pos and pos[0].isdigit() else 16
    bits = max(1, min(bits, 64))
    src = algorithms.qrng({"n": bits})
    if jobs.kind_of(f["backend"]) == "simulator":
        job = jobs.submit(src, backend="simulator", shots=1, name="qrng", source="terminal", memory=True)
        for _ in range(100):
            j = jobs.get(job["id"])
            if j and j["status"] in jobs.FINAL:
                break
            time.sleep(0.05)
        j = jobs.get(job["id"])
        if j and j.get("results"):
            b = j["results"][0]["memory"][0]
            ctx.p(f"{CYN}{b}{R} = {B}{int(b, 2)}{R}  {GRY}(simulator; use -b <qpu> for physical randomness){R}")
        return
    job = jobs.submit(src, backend=f["backend"], shots=1, name="qrng", source="terminal", memory=True)
    ctx.p(f"{GRN}✓{R} QRNG job {job['id']} sent to {f['backend']}. Check with 'result {job['id']}'.")
    ctx.watch = job["id"]


@cmd("connect", "connect", "Reconnect to IBM Quantum.")
def c_connect(ctx: Ctx, args):
    st = ibm.connect()
    ctx.p(f"IBM link: {ibm.summary_line()}")
    if st["state"] == "connected":
        ctx.p(f"QPUs: {', '.join(st['backends'])}")


@cmd("import", "import <ibm-job-id>", "Import a job from your IBM Quantum account.")
def c_import(ctx: Ctx, args):
    if not args:
        ctx.p("usage: import <ibm-job-id>")
        return
    j = jobs.import_remote(args[0])
    ctx.p(f"imported as {j['id']}")


@cmd("py", "py <expression>", "Evaluate a Python/Qiskit expression in the Lab kernel.", ("python",))
def c_py(ctx: Ctx, args):
    from . import lab

    code = " ".join(args)
    if not code:
        ctx.open = {"app": "lab"}
        return
    r = lab.execute("terminal", code)
    if r["stdout"]:
        ctx.p(r["stdout"].rstrip("\n"))
    if r["result"] is not None:
        ctx.p(r["result"])
    if r["error"]:
        ctx.p(f"{RED}{r['error'].rstrip()}{R}")


def complete(line: str, cwd: str) -> list[str]:
    parts = line.split(" ")
    if len(parts) == 1:
        return sorted(c for c in COMMANDS if c.startswith(parts[0]))
    frag = parts[-1]
    base = frag.rsplit("/", 1)[0] if "/" in frag else ""
    dirp = vfs.norm(base or ".", cwd)
    try:
        items = vfs.listdir(dirp)
    except vfs.FSError:
        return []
    pre = frag.rsplit("/", 1)[-1]
    return sorted((base + "/" if base else "") + e["name"] + ("/" if e["type"] == "dir" else "") for e in items if e["name"].startswith(pre))


def run_line(line: str, cwd: str = "/") -> dict:
    ctx = Ctx(vfs.norm(cwd))
    line = line.strip()
    if not line:
        return {"output": "", "cwd": ctx.cwd}
    try:
        args = shlex.split(line, posix=True)
    except ValueError as exc:
        return {"output": f"{RED}qsh: {exc}{R}", "cwd": ctx.cwd}
    name, rest = args[0], args[1:]
    entry = COMMANDS.get(name)
    if not entry:
        return {"output": f"{RED}qsh: command not found: {name}{R}  {GRY}(try 'help'){R}", "cwd": ctx.cwd}
    try:
        entry[0](ctx, rest)
    except (vfs.FSError, circuits.CircuitError, ValueError, KeyError, RuntimeError) as exc:
        ctx.p(f"{RED}{name}: {exc}{R}")
    except Exception as exc:  # noqa: BLE001
        ctx.p(f"{RED}{name}: {exc.__class__.__name__}: {exc}{R}")
    return {"output": "\n".join(ctx.out), "cwd": ctx.cwd, "clear": ctx.clear, "open": ctx.open, "watch": ctx.watch}
