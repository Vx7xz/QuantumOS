"""Quantum Lab: persistent Python/Qiskit kernels (one namespace per session id)."""
from __future__ import annotations

import ast
import contextlib
import io
import threading
import traceback

_sessions: dict[str, dict] = {}
_lock = threading.Lock()

PRELUDE = """
import math, numpy as np
from qiskit import QuantumCircuit, transpile, qasm2, qasm3
from qiskit.quantum_info import Statevector, Operator, DensityMatrix, SparsePauliOp
from qiskit.circuit.library import *
"""


class _QOS:
    """Helpers exposed to Lab code as `qos`."""

    def service(self):
        from . import ibm

        return ibm.service()

    def backends(self):
        from . import ibm

        return [b["name"] for b in ibm.list_backends()]

    def run(self, circuit, backend: str = "simulator", shots: int = 1024, name: str | None = None):
        """Submit a QuantumCircuit (or QASM string) through the QuantumOS scheduler. Returns job id."""
        from . import jobs

        src = circuit if isinstance(circuit, str) else _to_qasm(circuit)
        return jobs.submit(src, backend=backend, shots=shots, name=name or "lab-job", source="lab")["id"]

    def wait(self, job_id: str, timeout: float = 600):
        import time

        from . import jobs

        t0 = time.time()
        while time.time() - t0 < timeout:
            j = jobs.get(job_id)
            if j and j["status"] in jobs.FINAL:
                if j.get("error"):
                    raise RuntimeError(j["error"])
                return j["results"][0]["counts"] if j.get("results") else None
            time.sleep(0.5)
        raise TimeoutError(job_id)

    def counts(self, job_id: str):
        from . import jobs

        j = jobs.get(job_id)
        return j["results"][0]["counts"] if j and j.get("results") else None

    def save(self, path: str, text: str):
        from . import vfs

        return vfs.write(path, text)

    def read(self, path: str):
        from . import vfs

        return vfs.read(path)

    def __repr__(self):
        return "<QuantumOS helpers: qos.run(qc, backend, shots), qos.wait(id), qos.counts(id), qos.backends(), qos.service(), qos.save(path, text), qos.read(path)>"


def _to_qasm(qc) -> str:
    from qiskit import qasm2, qasm3

    try:
        return qasm2.dumps(qc)
    except Exception:
        return qasm3.dumps(qc)


def _namespace(sid: str) -> dict:
    with _lock:
        ns = _sessions.get(sid)
        if ns is None:
            ns = {"__name__": "__qlab__", "qos": _QOS()}
            exec(PRELUDE, ns)  # noqa: S102 - trusted prelude
            _sessions[sid] = ns
        return ns


def reset(sid: str) -> None:
    with _lock:
        _sessions.pop(sid, None)


def execute(sid: str, code: str) -> dict:
    ns = _namespace(sid)
    out, err = io.StringIO(), io.StringIO()
    result = None
    error = None
    try:
        tree = ast.parse(code, mode="exec")
        last_expr = None
        if tree.body and isinstance(tree.body[-1], ast.Expr):
            last_expr = ast.Expression(tree.body.pop().value)
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            exec(compile(tree, "<cell>", "exec"), ns)  # noqa: S102 - local user code by design
            if last_expr is not None:
                val = eval(compile(last_expr, "<cell>", "eval"), ns)  # noqa: S307
                if val is not None:
                    ns["_"] = val
                    result = _render(val)
    except Exception:  # noqa: BLE001
        tb = traceback.format_exc().splitlines()
        # trim kernel frames
        keep = [ln for ln in tb if "server\\lab.py" not in ln and "server/lab.py" not in ln]
        error = "\n".join(keep)
    return {"stdout": out.getvalue() + err.getvalue(), "result": result, "error": error}


def _render(val) -> str:
    try:
        from qiskit import QuantumCircuit

        if isinstance(val, QuantumCircuit):
            return str(val.draw(output="text", fold=120))
    except Exception:
        pass
    text = repr(val)
    return text if len(text) < 20000 else text[:20000] + "\n... (truncated)"
