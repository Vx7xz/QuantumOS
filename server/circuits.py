"""Circuit services: OpenQASM parsing, analysis, drawing, composer import, transpile stats."""
from __future__ import annotations

import math
import re
from typing import Any

from qiskit import QuantumCircuit, qasm2, qasm3, transpile

MAX_STATEVECTOR_QUBITS = 14

COMPOSER_GATES = {
    "h", "x", "y", "z", "s", "sdg", "t", "tdg", "sx", "sxdg", "rx", "ry", "rz", "p", "u", "id",
    "cx", "cy", "cz", "ch", "swap", "ccx", "cswap", "cp", "crx", "cry", "crz", "measure", "reset", "barrier",
}
# (number of controls, number of targets)
GATE_SHAPE = {
    "cx": (1, 1), "cy": (1, 1), "cz": (1, 1), "ch": (1, 1), "cp": (1, 1), "crx": (1, 1), "cry": (1, 1), "crz": (1, 1),
    "ccx": (2, 1), "cswap": (1, 2), "swap": (0, 2),
}


class CircuitError(ValueError):
    def __init__(self, message: str, line: int | None = None):
        super().__init__(message)
        self.line = line


def parse(source: str) -> QuantumCircuit:
    src = source.strip()
    if not src:
        raise CircuitError("Empty circuit source.")
    try:
        if re.search(r"OPENQASM\s+3", src):
            return qasm3.loads(src)
        if not src.startswith("OPENQASM"):
            src = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n' + src
        return qasm2.loads(src, custom_instructions=qasm2.LEGACY_CUSTOM_INSTRUCTIONS)
    except Exception as exc:  # noqa: BLE001
        msg = str(exc)
        m = re.search(r"line (\d+)", msg)
        raise CircuitError(msg.strip().splitlines()[-1][:400] if msg else "Parse error", int(m.group(1)) if m else None) from exc


def has_measurements(qc: QuantumCircuit) -> bool:
    return any(inst.operation.name == "measure" for inst in qc.data)


def ensure_measured(qc: QuantumCircuit) -> tuple[QuantumCircuit, bool]:
    if has_measurements(qc):
        return qc, False
    qc2 = qc.copy()
    qc2.measure_all()
    return qc2, True


def to_qasm2(qc: QuantumCircuit) -> str:
    return qasm2.dumps(qc)


def to_qasm3(qc: QuantumCircuit) -> str:
    return qasm3.dumps(qc)


def draw(qc: QuantumCircuit, fold: int = 120) -> str:
    try:
        return str(qc.draw(output="text", fold=fold))
    except Exception as exc:  # noqa: BLE001
        return f"(diagram unavailable: {exc})"


def statevector(qc: QuantumCircuit) -> dict | None:
    if qc.num_qubits > MAX_STATEVECTOR_QUBITS:
        return None
    from qiskit.quantum_info import Statevector

    try:
        bare = qc.remove_final_measurements(inplace=False)
        if any(i.operation.name in ("measure", "reset") for i in bare.data):
            return None
        sv = Statevector.from_instruction(bare)
    except Exception:
        return None
    amps = []
    n = qc.num_qubits
    for idx, a in enumerate(sv.data):
        p = abs(a) ** 2
        if p > 1e-10:
            amps.append({"state": format(idx, f"0{n}b"), "re": float(a.real), "im": float(a.imag), "p": float(p)})
    return {"num_qubits": n, "amplitudes": amps}


def analyze(source: str) -> dict:
    qc = parse(source)
    ops = {k: int(v) for k, v in qc.count_ops().items()}
    twoq = sum(1 for i in qc.data if i.operation.num_qubits >= 2 and i.operation.name != "barrier")
    return {
        "num_qubits": qc.num_qubits,
        "num_clbits": qc.num_clbits,
        "depth": qc.depth(),
        "size": qc.size(),
        "ops": ops,
        "two_qubit_gates": twoq,
        "has_measurements": has_measurements(qc),
        "drawing": draw(qc),
        "qasm2": _safe(lambda: to_qasm2(qc)),
        "qasm3": _safe(lambda: to_qasm3(qc)),
        "statevector": statevector(qc),
    }


def _safe(fn):
    try:
        return fn()
    except Exception as exc:  # noqa: BLE001
        return f"// export failed: {exc}"


def transpile_stats(source: str, backend, optimization_level: int = 2) -> dict:
    from qiskit.transpiler import generate_preset_pass_manager

    qc, _ = ensure_measured(parse(source))
    pm = generate_preset_pass_manager(optimization_level=optimization_level, backend=backend)
    isa = pm.run(qc)
    return isa_stats(isa) | {"drawing": draw(isa, fold=160) if isa.num_qubits <= 40 else _compact_drawing(isa)}


def _compact_drawing(isa: QuantumCircuit) -> str:
    used = sorted({isa.find_bit(q).index for inst in isa.data for q in inst.qubits})
    return f"(ISA circuit spans {isa.num_qubits} device qubits; active physical qubits: {used})"


def isa_stats(isa: QuantumCircuit) -> dict:
    ops = {k: int(v) for k, v in isa.count_ops().items()}
    twoq = sum(1 for i in isa.data if i.operation.num_qubits == 2)
    layout = None
    try:
        if isa.layout is not None:
            layout = [int(x) for x in isa.layout.final_index_layout()]
    except Exception:
        layout = None
    return {"depth": isa.depth(), "size": isa.size(), "ops": ops, "two_qubit_gates": twoq, "physical_qubits": layout}


def import_for_composer(source: str) -> dict:
    """Convert any circuit into composer grid ops (gate, controls, targets, params, col)."""
    qc = parse(source)
    basis = sorted(COMPOSER_GATES - {"barrier", "measure", "reset", "id"})
    needs = any(i.operation.name not in COMPOSER_GATES for i in qc.data)
    if needs:
        qc = transpile(qc, basis_gates=basis + ["measure", "reset", "barrier"], optimization_level=0)
    nq = qc.num_qubits
    next_free = [0] * max(nq, 1)
    ops: list[dict[str, Any]] = []
    for inst in qc.data:
        name = inst.operation.name
        qs = [qc.find_bit(q).index for q in inst.qubits]
        if not qs:
            continue
        if name == "barrier":
            lo, hi = min(qs), max(qs)
            col = max(next_free[lo : hi + 1])
            for q in qs:
                ops.append({"g": "barrier", "c": [], "t": [q], "p": [], "col": col})
            for q in range(lo, hi + 1):
                next_free[q] = col + 1
            continue
        lo, hi = min(qs), max(qs)
        col = max(next_free[lo : hi + 1])
        nc, nt = GATE_SHAPE.get(name, (0, len(qs)))
        op: dict[str, Any] = {
            "g": name,
            "c": qs[:nc],
            "t": qs[nc:],
            "p": [float(p) if not hasattr(p, "parameters") else 0.0 for p in inst.operation.params],
            "col": col,
        }
        if name == "measure":
            op["cl"] = qc.find_bit(inst.clbits[0]).index if inst.clbits else qs[0]
        ops.append(op)
        for q in range(lo, hi + 1):
            next_free[q] = col + 1
    return {"qubits": nq, "clbits": qc.num_clbits, "ops": ops, "converted": needs}


def fmt_angle(x: float) -> str:
    for num, den in ((1, 1), (1, 2), (1, 4), (3, 4), (1, 3), (2, 3), (1, 8)):
        for sign in (1, -1):
            if abs(x - sign * math.pi * num / den) < 1e-9:
                s = "-" if sign < 0 else ""
                n = "" if num == 1 else f"{num}*"
                return f"{s}{n}pi" + ("" if den == 1 else f"/{den}")
    return f"{x:.6g}"
