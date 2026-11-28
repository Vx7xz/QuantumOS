"""Built-in quantum algorithm library. Each entry builds an OpenQASM 2.0 program."""
from __future__ import annotations

import math
from typing import Any, Callable

HEADER = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n'


def _prog(n: int, body: list[str], c: int | None = None) -> str:
    c = n if c is None else c
    return HEADER + f"qreg q[{n}];\ncreg c[{c}];\n" + "\n".join(body) + "\n"


def bell(params: dict) -> str:
    variant = params.get("variant", "phi+")
    body = ["h q[0];", "cx q[0],q[1];"]
    if variant in ("phi-", "psi-"):
        body.append("z q[0];")
    if variant in ("psi+", "psi-"):
        body.append("x q[1];")
    body += ["barrier q[0],q[1];", "measure q[0] -> c[0];", "measure q[1] -> c[1];"]
    return _prog(2, body)


def ghz(params: dict) -> str:
    n = max(2, min(int(params.get("n", 5)), 127))
    body = ["h q[0];"] + [f"cx q[{i}],q[{i + 1}];" for i in range(n - 1)]
    body += ["barrier q;", "measure q -> c;"]
    return _prog(n, body)


def qrng(params: dict) -> str:
    n = max(1, min(int(params.get("n", 8)), 127))
    return _prog(n, ["h q;", "measure q -> c;"])


def _mcz(qs: list[int]) -> list[str]:
    if len(qs) == 1:
        return [f"z q[{qs[0]}];"]
    if len(qs) == 2:
        return [f"cz q[{qs[0]}],q[{qs[1]}];"]
    if len(qs) == 3:
        a, b, t = qs
        return [f"h q[{t}];", f"ccx q[{a}],q[{b}],q[{t}];", f"h q[{t}];"]
    if len(qs) == 4:
        a, b, c, t = qs
        return [f"h q[{t}];", f"c3x q[{a}],q[{b}],q[{c}],q[{t}];", f"h q[{t}];"]
    raise ValueError("Grover supports 2-4 qubits")


def grover(params: dict) -> str:
    marked = str(params.get("marked", "101")).strip()
    if not marked or any(ch not in "01" for ch in marked):
        raise ValueError("marked must be a bitstring like 101")
    n = len(marked)
    if n < 2 or n > 4:
        raise ValueError("Grover demo supports 2 to 4 qubits")
    qs = list(range(n))
    iters = max(1, int(params.get("iterations", 0)) or round(math.pi / 4 * math.sqrt(2**n) - 0.5))
    body = [f"h q[{i}];" for i in qs]
    # bitstring is written q[n-1]..q[0]
    flips = [n - 1 - i for i, ch in enumerate(marked) if ch == "0"]
    for _ in range(iters):
        body.append("barrier q;")
        body += [f"x q[{i}];" for i in flips]
        body += _mcz(qs)
        body += [f"x q[{i}];" for i in flips]
        body.append("barrier q;")
        body += [f"h q[{i}];" for i in qs] + [f"x q[{i}];" for i in qs]
        body += _mcz(qs)
        body += [f"x q[{i}];" for i in qs] + [f"h q[{i}];" for i in qs]
    body += ["barrier q;", "measure q -> c;"]
    return _prog(n, body)


def bernstein_vazirani(params: dict) -> str:
    secret = str(params.get("secret", "1011")).strip()
    if not secret or any(ch not in "01" for ch in secret):
        raise ValueError("secret must be a bitstring")
    n = len(secret)
    anc = n
    body = [f"x q[{anc}];", f"h q[{anc}];"] + [f"h q[{i}];" for i in range(n)] + ["barrier q;"]
    for i, ch in enumerate(reversed(secret)):
        if ch == "1":
            body.append(f"cx q[{i}],q[{anc}];")
    body += ["barrier q;"] + [f"h q[{i}];" for i in range(n)]
    body += [f"measure q[{i}] -> c[{i}];" for i in range(n)]
    return _prog(n + 1, body, n)


def deutsch_jozsa(params: dict) -> str:
    n = max(1, min(int(params.get("n", 3)), 10))
    kind = params.get("oracle", "balanced")
    anc = n
    body = [f"x q[{anc}];", f"h q[{anc}];"] + [f"h q[{i}];" for i in range(n)] + ["barrier q;"]
    if kind == "balanced":
        body += [f"cx q[{i}],q[{anc}];" for i in range(n)]
    elif kind == "constant1":
        body.append(f"x q[{anc}];")
    body += ["barrier q;"] + [f"h q[{i}];" for i in range(n)]
    body += [f"measure q[{i}] -> c[{i}];" for i in range(n)]
    return _prog(n + 1, body, n)


def qft(params: dict) -> str:
    n = max(2, min(int(params.get("n", 3)), 10))
    value = int(params.get("input", 5)) % (2**n)
    inverse_check = bool(params.get("roundtrip", True))
    body = [f"x q[{i}];" for i in range(n) if (value >> i) & 1]
    body.append("barrier q;")
    ops: list[str] = []
    for j in reversed(range(n)):
        ops.append(f"h q[{j}];")
        for k in reversed(range(j)):
            ops.append(f"cp(pi/{2 ** (j - k)}) q[{k}],q[{j}];")
    for i in range(n // 2):
        ops.append(f"swap q[{i}],q[{n - 1 - i}];")
    body += ops
    if inverse_check:
        inv: list[str] = []
        for line in reversed(ops):
            if line.startswith("cp(pi/"):
                inv.append(line.replace("cp(pi/", "cp(-pi/"))
            else:
                inv.append(line)
        body += ["barrier q;"] + inv
    body += ["barrier q;", "measure q -> c;"]
    return _prog(n, body)


def teleportation(params: dict) -> str:
    theta = float(params.get("theta", 1.2))
    phi = float(params.get("phi", 0.7))
    body = [
        f"ry({theta}) q[0];", f"rz({phi}) q[0];", "barrier q;",
        "h q[1];", "cx q[1],q[2];", "barrier q;",
        "cx q[0],q[1];", "h q[0];", "barrier q;",
        # deferred-measurement corrections (no classical feed-forward needed)
        "cx q[1],q[2];", "cz q[0],q[2];", "barrier q;",
        # undo the preparation on Bob's qubit: ideal result is |0>
        f"rz({-phi}) q[2];", f"ry({-theta}) q[2];",
        "measure q[2] -> c[0];",
    ]
    return _prog(3, body, 1)


def superdense(params: dict) -> str:
    bits = str(params.get("bits", "10"))
    if len(bits) != 2 or any(ch not in "01" for ch in bits):
        raise ValueError("bits must be two bits, e.g. 10")
    body = ["h q[0];", "cx q[0],q[1];", "barrier q;"]
    # Result is read as c[1]c[0]: c[1] comes from the X flip, c[0] from the Z flip.
    if bits[0] == "1":
        body.append("x q[0];")
    if bits[1] == "1":
        body.append("z q[0];")
    body += ["barrier q;", "cx q[0],q[1];", "h q[0];", "measure q[0] -> c[0];", "measure q[1] -> c[1];"]
    return _prog(2, body)


def phase_estimation(params: dict) -> str:
    n = max(2, min(int(params.get("n", 4)), 8))
    phase = float(params.get("phase", 0.3125))  # eigenphase of U = P(2*pi*phase)
    t = n
    body = [f"x q[{t}];"] + [f"h q[{i}];" for i in range(n)]
    for i in range(n):
        body.append(f"cp({2 * math.pi * phase * (2**i)}) q[{i}],q[{t}];")
    body.append("barrier q;")
    for i in range(n // 2):
        body.append(f"swap q[{i}],q[{n - 1 - i}];")
    for j in range(n):
        for k in range(j):
            body.append(f"cp({-math.pi / 2 ** (j - k)}) q[{k}],q[{j}];")
        body.append(f"h q[{j}];")
    body += ["barrier q;"] + [f"measure q[{i}] -> c[{i}];" for i in range(n)]
    return _prog(n + 1, body, n)


ALGORITHMS: dict[str, dict[str, Any]] = {
    "bell": {
        "name": "Bell State", "category": "Entanglement", "build": bell,
        "params": [{"key": "variant", "label": "Bell state", "type": "select", "options": ["phi+", "phi-", "psi+", "psi-"], "default": "phi+"}],
        "summary": "Entangle two qubits into a maximally entangled Bell pair.",
        "explain": "A Hadamard puts q0 into superposition; a CNOT copies that superposition into a correlation with q1. "
        "Measuring gives only 00 and 11 (or 01/10 for the psi states) with equal probability. On real hardware, small 01/10 counts reveal gate and readout noise.",
        "expect": "Two outcomes with ~50% each.",
    },
    "ghz": {
        "name": "GHZ State", "category": "Entanglement", "build": ghz,
        "params": [{"key": "n", "label": "Qubits", "type": "int", "min": 2, "max": 127, "default": 5}],
        "summary": "Entangle N qubits: all zeros or all ones.",
        "explain": "The Greenberger-Horne-Zeilinger state (|0...0> + |1...1>)/sqrt(2) is a benchmark for multi-qubit coherence. "
        "Fidelity on a QPU drops as N grows, which you can see as the spread of wrong bitstrings.",
        "expect": "Only all-0 and all-1 strings ideally.",
    },
    "grover": {
        "name": "Grover Search", "category": "Search", "build": grover,
        "params": [
            {"key": "marked", "label": "Marked state (2-4 bits)", "type": "text", "default": "101"},
            {"key": "iterations", "label": "Iterations (0 = optimal)", "type": "int", "min": 0, "max": 5, "default": 0},
        ],
        "summary": "Amplitude amplification finds a marked item quadratically faster.",
        "explain": "An oracle flips the phase of the marked state; the diffusion operator reflects all amplitudes about their mean. "
        "After ~pi/4*sqrt(N) rounds the marked state dominates.",
        "expect": "The marked bitstring has the highest probability.",
    },
    "bv": {
        "name": "Bernstein-Vazirani", "category": "Oracle", "build": bernstein_vazirani,
        "params": [{"key": "secret", "label": "Secret bitstring", "type": "text", "default": "1011"}],
        "summary": "Recover a hidden bitstring with a single oracle query.",
        "explain": "Classically you need n queries to learn an n-bit secret s from f(x)=s.x mod 2. Phase kickback lets one quantum query reveal all of s.",
        "expect": "The secret string appears with near-100% probability.",
    },
    "dj": {
        "name": "Deutsch-Jozsa", "category": "Oracle", "build": deutsch_jozsa,
        "params": [
            {"key": "n", "label": "Input qubits", "type": "int", "min": 1, "max": 10, "default": 3},
            {"key": "oracle", "label": "Oracle", "type": "select", "options": ["balanced", "constant0", "constant1"], "default": "balanced"},
        ],
        "summary": "Decide constant vs balanced in one query.",
        "explain": "If the oracle is constant every input qubit returns to |0>; if balanced, the all-zero outcome has zero amplitude.",
        "expect": "All zeros = constant; anything else = balanced.",
    },
    "qft": {
        "name": "Quantum Fourier Transform", "category": "Transforms", "build": qft,
        "params": [
            {"key": "n", "label": "Qubits", "type": "int", "min": 2, "max": 10, "default": 3},
            {"key": "input", "label": "Input integer", "type": "int", "min": 0, "max": 1023, "default": 5},
            {"key": "roundtrip", "label": "Apply inverse QFT (round trip)", "type": "bool", "default": True},
        ],
        "summary": "The quantum analogue of the discrete Fourier transform.",
        "explain": "QFT maps basis state |x> to a phase-encoded superposition. With the round-trip option the inverse QFT restores |x>, a good test of controlled-phase accuracy.",
        "expect": "Round trip returns the input integer; QFT alone gives a uniform distribution.",
    },
    "qpe": {
        "name": "Phase Estimation", "category": "Transforms", "build": phase_estimation,
        "params": [
            {"key": "n", "label": "Counting qubits", "type": "int", "min": 2, "max": 8, "default": 4},
            {"key": "phase", "label": "Eigenphase (0-1)", "type": "float", "min": 0, "max": 1, "default": 0.3125},
        ],
        "summary": "Estimate the eigenphase of a unitary, the core of Shor's algorithm.",
        "explain": "Controlled powers of U = P(2*pi*phase) kick back phases onto counting qubits; an inverse QFT reads the phase out as a binary fraction.",
        "expect": "Outcome / 2^n approximates the phase (0.3125 = 0101 for n=4).",
    },
    "teleport": {
        "name": "Quantum Teleportation", "category": "Communication", "build": teleportation,
        "params": [
            {"key": "theta", "label": "State theta", "type": "float", "min": 0, "max": 3.1416, "default": 1.2},
            {"key": "phi", "label": "State phi", "type": "float", "min": 0, "max": 6.2832, "default": 0.7},
        ],
        "summary": "Move an unknown qubit state using entanglement.",
        "explain": "Alice entangles her unknown state with half of a Bell pair and Bob applies corrections (deferred-measurement form). "
        "Undoing the preparation on Bob's qubit should yield |0> if the teleport succeeded.",
        "expect": "Outcome 0 with high probability = successful teleport.",
    },
    "superdense": {
        "name": "Superdense Coding", "category": "Communication", "build": superdense,
        "params": [{"key": "bits", "label": "Two classical bits", "type": "select", "options": ["00", "01", "10", "11"], "default": "10"}],
        "summary": "Send two classical bits with one qubit.",
        "explain": "Alice encodes 2 bits by applying I, X, Z or XZ to her half of a Bell pair; Bob decodes with a Bell measurement.",
        "expect": "The two bits you chose are received.",
    },
    "qrng": {
        "name": "Quantum Random Bits", "category": "Randomness", "build": qrng,
        "params": [{"key": "n", "label": "Qubits", "type": "int", "min": 1, "max": 127, "default": 8}],
        "summary": "Hadamard + measure: physically random bits.",
        "explain": "Each qubit in |+> collapses to 0 or 1 with 50% probability; on a QPU this randomness is physical, not pseudo-random.",
        "expect": "Uniform distribution over all bitstrings.",
    },
}


def catalog() -> list[dict]:
    return [
        {k: v for k, v in a.items() if k != "build"} | {"id": aid}
        for aid, a in ALGORITHMS.items()
    ]


def build(aid: str, params: dict | None = None) -> str:
    if aid not in ALGORITHMS:
        raise KeyError(aid)
    p = {x["key"]: x.get("default") for x in ALGORITHMS[aid]["params"]}
    p.update({k: v for k, v in (params or {}).items() if v is not None and v != ""})
    fn: Callable[[dict], str] = ALGORITHMS[aid]["build"]
    return fn(p)


SAMPLES = {
    "bell.qasm": ("bell", {}),
    "ghz5.qasm": ("ghz", {"n": 5}),
    "grover_101.qasm": ("grover", {"marked": "101"}),
    "bernstein_vazirani.qasm": ("bv", {"secret": "1011"}),
    "qft_roundtrip.qasm": ("qft", {"n": 3, "input": 5}),
    "teleportation.qasm": ("teleport", {}),
    "phase_estimation.qasm": ("qpe", {}),
}
