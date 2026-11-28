"""IBM Quantum link: connection, backend discovery, calibration data, usage, remote jobs."""
from __future__ import annotations

import logging
import statistics
import threading
import time
from typing import Any

from . import config, events

logging.getLogger("qiskit_ibm_runtime").setLevel(logging.ERROR)

_lock = threading.RLock()
_service = None
_state: dict[str, Any] = {
    "state": "disconnected",  # disconnected | connecting | connected | error
    "error": None,
    "instance": None,
    "plan": None,
    "channel": None,
    "connected_at": None,
    "backends": [],
}
_cache: dict[str, tuple[float, Any]] = {}
_backend_objs: dict[str, Any] = {}


def _cached(key: str, ttl: float, fn):
    now = time.time()
    hit = _cache.get(key)
    if hit and now - hit[0] < ttl:
        return hit[1]
    val = fn()
    _cache[key] = (now, val)
    return val


def invalidate(prefix: str = "") -> None:
    for k in list(_cache):
        if k.startswith(prefix):
            _cache.pop(k, None)


def status() -> dict:
    with _lock:
        return dict(_state)


def service():
    if _service is None:
        raise RuntimeError("Not connected to IBM Quantum. Open Settings > IBM Quantum to connect.")
    return _service


def connected() -> bool:
    return _service is not None


def connect(token: str | None = None, instance: str | None = None) -> dict:
    """Blocking connect. Safe to call from a worker thread."""
    global _service
    from qiskit_ibm_runtime import QiskitRuntimeService

    settings = config.load_settings()
    token = (token or config.get_ibm_token()).strip()
    instance = instance if instance is not None else settings.get("ibm_instance") or None
    channel = settings.get("ibm_channel") or "ibm_quantum_platform"
    with _lock:
        _state.update(state="connecting", error=None)
    events.publish("ibm", status=status())
    events.log("ibm", f"Connecting to IBM Quantum Platform (channel={channel})")
    if not token:
        with _lock:
            _state.update(state="error", error="No IBM Quantum API key configured.")
        events.publish("ibm", status=status())
        return status()
    try:
        kwargs: dict[str, Any] = {"channel": channel, "token": token}
        if instance:
            kwargs["instance"] = instance
        svc = QiskitRuntimeService(**kwargs)
        plan = None
        inst_name = instance
        try:
            insts = svc.instances()
            if insts:
                pick = next((i for i in insts if instance and instance in (i.get("name"), i.get("crn"))), insts[0])
                plan = pick.get("plan")
                inst_name = pick.get("name")
        except Exception:
            pass
        names = [b.name for b in svc.backends()]
        with _lock:
            _service = svc
            _backend_objs.clear()
            invalidate()
            _state.update(
                state="connected",
                error=None,
                instance=inst_name,
                plan=plan,
                channel=channel,
                connected_at=time.time(),
                backends=names,
            )
        events.log("ibm", f"Connected. Instance '{inst_name}' ({plan}). QPUs: {', '.join(names)}")
        events.notify("IBM Quantum connected", f"{len(names)} quantum processors online: {', '.join(names)}", "success", app="devices")
    except Exception as exc:  # noqa: BLE001
        msg = str(exc).splitlines()[0][:300]
        with _lock:
            _service = None
            _state.update(state="error", error=msg)
        events.log("ibm", f"Connection failed: {msg}", "error")
        events.notify("IBM Quantum connection failed", msg, "error", app="settings")
    events.publish("ibm", status=status())
    return status()


def connect_async(token: str | None = None, instance: str | None = None) -> None:
    threading.Thread(target=connect, args=(token, instance), daemon=True, name="ibm-connect").start()


def get_backend(name: str):
    svc = service()
    if name in ("least_busy", "auto"):
        b = svc.least_busy(operational=True, simulator=False)
        _backend_objs[b.name] = b
        return b
    if name not in _backend_objs:
        _backend_objs[name] = svc.backend(name)
    return _backend_objs[name]


def list_backends(refresh: bool = False) -> list[dict]:
    if refresh:
        invalidate("backends")

    def fetch():
        out = []
        for b in service().backends():
            _backend_objs[b.name] = b
            try:
                st = b.status()
                operational, pending, msg = st.operational, st.pending_jobs, st.status_msg
            except Exception as exc:  # noqa: BLE001
                operational, pending, msg = False, None, str(exc)[:80]
            cfg = b.configuration()
            proc = getattr(cfg, "processor_type", None) or {}
            out.append(
                {
                    "name": b.name,
                    "num_qubits": b.num_qubits,
                    "operational": operational,
                    "pending_jobs": pending,
                    "status_msg": msg,
                    "processor": f"{proc.get('family', '')} r{proc.get('revision', '')}".strip() if proc else "",
                    "basis_gates": list(getattr(cfg, "basis_gates", []) or []),
                    "max_shots": getattr(cfg, "max_shots", None),
                    "online_date": str(getattr(b, "online_date", "") or ""),
                    "version": getattr(b, "backend_version", ""),
                }
            )
        out.sort(key=lambda d: (not d["operational"], d["pending_jobs"] if d["pending_jobs"] is not None else 1e9))
        return out

    return _cached("backends", 30, fetch)


def _layout(n: int, edges: list[tuple[int, int]]) -> list[list[float]]:
    """Heuristic heavy-hex layout: chains of consecutive ids form rows, the rest bridge rows."""
    adj: dict[int, set[int]] = {i: set() for i in range(n)}
    for a, b in edges:
        adj[a].add(b)
        adj[b].add(a)
    rows: list[list[int]] = []
    in_row: dict[int, tuple[int, int]] = {}
    i = 0
    while i < n:
        j = i
        while j + 1 < n and (j + 1) in adj[j]:
            j += 1
        if j - i + 1 >= 3:
            rows.append(list(range(i, j + 1)))
        i = j + 1
    for r, row in enumerate(rows):
        for x, q in enumerate(row):
            in_row[q] = (r, x)
    if not rows or len(in_row) < n * 0.6:
        import math

        side = math.ceil(math.sqrt(n))
        return [[float(k % side), float(k // side)] for k in range(n)]
    # Align rows: shift each row so that bridges are vertical where possible.
    offsets = [0.0] * len(rows)
    for r in range(1, len(rows)):
        diffs = []
        for q in range(n):
            if q in in_row:
                continue
            nb = [in_row[m] for m in adj[q] if m in in_row]
            ups = [p for p in nb if p[0] == r - 1]
            downs = [p for p in nb if p[0] == r]
            if ups and downs:
                diffs.append((ups[0][1] + offsets[r - 1]) - downs[0][1])
        if diffs:
            offsets[r] = statistics.median(diffs)
    coords: list[list[float] | None] = [None] * n
    for q, (r, x) in in_row.items():
        coords[q] = [x + offsets[r], r * 2.0]
    for q in range(n):
        if coords[q] is None:
            nb = [coords[m] for m in adj[q] if coords[m] is not None]
            if nb:
                coords[q] = [sum(c[0] for c in nb) / len(nb), sum(c[1] for c in nb) / len(nb) + (0 if len(nb) > 1 else 1)]
            else:
                coords[q] = [float(q % 10), -2.0]
    minx = min(c[0] for c in coords)  # type: ignore[index]
    return [[c[0] - minx, c[1]] for c in coords]  # type: ignore[index]


def backend_detail(name: str, refresh: bool = False) -> dict:
    if refresh:
        invalidate(f"detail:{name}")

    def fetch():
        b = get_backend(name)
        cfg = b.configuration()
        n = b.num_qubits
        edges_dir = [tuple(e) for e in b.coupling_map.get_edges()]
        und = sorted({tuple(sorted(e)) for e in edges_dir})
        props = b.properties()
        qubits = []
        for q in range(n):
            d: dict[str, Any] = {"q": q}
            try:
                raw = props._qubits.get(q, {})  # noqa: SLF001
                for key, val in raw.items():
                    v = val[0] if isinstance(val, tuple) else val
                    d[key] = v
            except Exception:
                pass
            qubits.append(d)
        two_q = {}
        one_q: dict[int, dict[str, float]] = {}
        basis = set(cfg.basis_gates)
        for g in props.gates:
            params = {p.name: p.value for p in g.parameters}
            if len(g.qubits) == 2 and g.gate in basis:
                key = tuple(sorted(g.qubits))
                err = params.get("gate_error")
                if err is not None:
                    two_q[key] = {"gate": g.gate, "error": err, "length": params.get("gate_length")}
            elif len(g.qubits) == 1 and g.gate in ("sx", "x"):
                one_q.setdefault(g.qubits[0], {})[g.gate + "_error"] = params.get("gate_error")
        for q, extra in one_q.items():
            if q < len(qubits):
                qubits[q].update(extra)

        def med(key):
            vals = [x[key] for x in qubits if isinstance(x.get(key), (int, float))]
            return statistics.median(vals) if vals else None

        twoq_errs = [v["error"] for v in two_q.values() if v["error"] is not None and v["error"] < 1]
        st = b.status()
        proc = getattr(cfg, "processor_type", None) or {}
        return {
            "name": b.name,
            "num_qubits": n,
            "processor": f"{proc.get('family', '')} r{proc.get('revision', '')}".strip() if proc else "",
            "basis_gates": list(cfg.basis_gates),
            "max_shots": getattr(cfg, "max_shots", None),
            "max_experiments": getattr(cfg, "max_experiments", None),
            "operational": st.operational,
            "pending_jobs": st.pending_jobs,
            "status_msg": st.status_msg,
            "last_calibration": str(props.last_update_date),
            "coords": _layout(n, und),
            "edges": [list(e) for e in und],
            "edge_props": [{"q": list(k), **v} for k, v in two_q.items()],
            "qubits": qubits,
            "medians": {
                "T1": med("T1"),
                "T2": med("T2"),
                "readout_error": med("readout_error"),
                "sx_error": med("sx_error"),
                "twoq_error": statistics.median(twoq_errs) if twoq_errs else None,
            },
            "twoq_gate": next(iter(two_q.values()))["gate"] if two_q else None,
        }

    return _cached(f"detail:{name}", 600, fetch)


def usage(refresh: bool = False) -> dict:
    if refresh:
        invalidate("usage")
    return _cached("usage", 60, lambda: dict(service().usage()))


def remote_jobs(limit: int = 30) -> list[dict]:
    def fetch():
        out = []
        for j in service().jobs(limit=limit):
            try:
                st = getattr(j, "_status", None) or j.status()
            except Exception:
                st = "UNKNOWN"
            try:
                bname = j.backend().name if j.backend() else None
            except Exception:
                bname = None
            out.append(
                {
                    "id": j.job_id(),
                    "status": str(st),
                    "backend": bname,
                    "created": j.creation_date.isoformat() if getattr(j, "creation_date", None) else None,
                    "tags": list(getattr(j, "tags", []) or []),
                    "primitive": getattr(j, "primitive_id", None),
                }
            )
        return out

    return _cached(f"remote_jobs:{limit}", 15, fetch)


def summary_line() -> str:
    s = status()
    if s["state"] == "connected":
        return f"connected to {s['channel']} / {s['instance']} ({s['plan']})"
    return s["state"] + (f": {s['error']}" if s.get("error") else "")
