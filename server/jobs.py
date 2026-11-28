"""Job scheduler: runs circuits on the ideal simulator, the noisy device emulator, or real IBM QPUs."""
from __future__ import annotations

import json
import threading
import time
import traceback
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from . import circuits, config, events, ibm

FINAL = {"DONE", "ERROR", "CANCELLED"}
MAX_SIM_QUBITS = 30
MAX_MEMORY = 100_000

_lock = threading.RLock()
_jobs: dict[str, dict] = {}
_remote: dict[str, Any] = {}  # local id -> RuntimeJobV2
_cancel_flags: set[str] = set()
_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="qjob")
_noise_cache: dict[str, tuple[float, Any]] = {}
_save_pending = threading.Event()


# ---------------------------------------------------------------- persistence
def load() -> None:
    if config.JOBS_FILE.exists():
        try:
            data = json.loads(config.JOBS_FILE.read_text(encoding="utf-8"))
            with _lock:
                for j in data:
                    _jobs[j["id"]] = j
        except Exception:
            pass
    # Local jobs interrupted by a shutdown cannot resume.
    with _lock:
        for j in _jobs.values():
            if j["status"] not in FINAL and not j.get("ibm_job_id"):
                j["status"] = "ERROR"
                j["error"] = "Interrupted by system shutdown."


def _save_now() -> None:
    with _lock:
        data = sorted(_jobs.values(), key=lambda j: j["created"])[-500:]
        payload = json.dumps(data)
    tmp = config.JOBS_FILE.with_suffix(".tmp")
    tmp.write_text(payload, encoding="utf-8")
    tmp.replace(config.JOBS_FILE)


def _saver() -> None:
    while True:
        _save_pending.wait()
        time.sleep(0.5)
        _save_pending.clear()
        try:
            _save_now()
        except Exception:
            pass


def _touch(job: dict, **changes) -> None:
    with _lock:
        job.update(changes)
        job["updated"] = time.time()
        snap = summary(job)
    _save_pending.set()
    events.publish("job", job=snap)


def summary(job: dict) -> dict:
    s = {k: v for k, v in job.items() if k not in ("results", "qasm")}
    s["has_results"] = bool(job.get("results"))
    if job.get("results"):
        s["counts"] = job["results"][0].get("counts")
    return s


# ---------------------------------------------------------------- public API
def list_jobs() -> list[dict]:
    with _lock:
        return [summary(j) for j in sorted(_jobs.values(), key=lambda j: j["created"], reverse=True)]


def get(job_id: str) -> dict | None:
    with _lock:
        j = _jobs.get(job_id)
        return json.loads(json.dumps(j)) if j else None


def delete(job_id: str) -> bool:
    with _lock:
        j = _jobs.pop(job_id, None)
    _save_pending.set()
    if j:
        events.publish("job_deleted", id=job_id)
    return j is not None


def kind_of(backend: str) -> str:
    if backend in ("simulator", "ideal", "sim", "aer"):
        return "simulator"
    if backend.startswith("noisy:"):
        return "noisy"
    return "qpu"


def submit(
    sources: list[str] | str,
    backend: str = "simulator",
    shots: int = 1024,
    name: str | None = None,
    source: str = "user",
    optimization_level: int | None = None,
    memory: bool = False,
    meta: dict | None = None,
) -> dict:
    if isinstance(sources, str):
        sources = [sources]
    if not sources:
        raise ValueError("No circuits supplied.")
    shots = int(shots)
    if shots < 1 or shots > 100_000:
        raise ValueError("Shots must be between 1 and 100000.")
    settings = config.load_settings()
    opt = int(optimization_level if optimization_level is not None else settings.get("optimization_level", 2))
    parsed = [circuits.parse(s) for s in sources]  # validate early, raise CircuitError
    kind = kind_of(backend)
    if kind == "simulator" and max(qc.num_qubits for qc in parsed) > MAX_SIM_QUBITS:
        raise ValueError(f"Ideal simulator supports up to {MAX_SIM_QUBITS} qubits. Use a real QPU.")
    if kind != "simulator" and not ibm.connected():
        raise ValueError("IBM Quantum is not connected. Check Settings > IBM Quantum.")
    jid = uuid.uuid4().hex[:10]
    job = {
        "id": jid,
        "name": name or f"job-{jid[:6]}",
        "source": source,
        "backend": backend,
        "backend_name": backend if kind == "qpu" else ("aer_simulator" if kind == "simulator" else backend[6:] + " (emulated)"),
        "kind": kind,
        "status": "QUEUED",
        "created": time.time(),
        "updated": time.time(),
        "started": None,
        "finished": None,
        "shots": shots,
        "optimization_level": opt,
        "memory": bool(memory),
        "num_circuits": len(sources),
        "num_qubits": max(qc.num_qubits for qc in parsed),
        "depth": max(qc.depth() for qc in parsed),
        "qasm": sources,
        "transpiled": None,
        "ibm_job_id": None,
        "results": None,
        "error": None,
        "usage_seconds": None,
        "auto_measured": False,
        "queue_position": None,
        "meta": meta or {},
    }
    with _lock:
        _jobs[jid] = job
    _touch(job)
    events.log("jobs", f"Job {jid} '{job['name']}' queued on {backend} ({shots} shots, {len(sources)} circuit(s))")
    _pool.submit(_execute, jid, parsed)
    return summary(job)


def cancel(job_id: str) -> dict:
    with _lock:
        job = _jobs.get(job_id)
    if not job:
        raise KeyError(job_id)
    if job["status"] in FINAL:
        return summary(job)
    _cancel_flags.add(job_id)
    rj = _remote.get(job_id)
    if rj is not None:
        try:
            rj.cancel()
        except Exception as exc:  # noqa: BLE001
            events.log("jobs", f"Cancel request for {job_id} failed: {exc}", "warn")
    if not job.get("ibm_job_id") or rj is not None:
        _touch(job, status="CANCELLED", finished=time.time())
    return summary(job)


def import_remote(ibm_job_id: str) -> dict:
    svc = ibm.service()
    rj = svc.job(ibm_job_id)
    jid = uuid.uuid4().hex[:10]
    bname = rj.backend().name if rj.backend() else "ibm"
    job = {
        "id": jid, "name": f"imported-{ibm_job_id[:8]}", "source": "ibm-cloud", "backend": bname, "backend_name": bname,
        "kind": "qpu", "status": "QUEUED", "created": rj.creation_date.timestamp() if rj.creation_date else time.time(),
        "updated": time.time(), "started": None, "finished": None, "shots": None, "optimization_level": None,
        "memory": False, "num_circuits": None, "num_qubits": None, "depth": None, "qasm": [], "transpiled": None,
        "ibm_job_id": ibm_job_id, "results": None, "error": None, "usage_seconds": None, "auto_measured": False,
        "queue_position": None, "meta": {"imported": True},
    }
    with _lock:
        _jobs[jid] = job
        _remote[jid] = rj
    _touch(job)
    return summary(job)


# ---------------------------------------------------------------- execution
def _counts_from_result(result, memory: bool) -> list[dict]:
    out = []
    for pub in result:
        data = pub.join_data()
        counts = {k: int(v) for k, v in data.get_counts().items()}
        entry: dict[str, Any] = {"counts": counts, "shots": int(sum(counts.values()))}
        if memory:
            entry["memory"] = data.get_bitstrings()[:MAX_MEMORY]
        out.append(entry)
    return out


def _noisy_backend(name: str):
    hit = _noise_cache.get(name)
    if hit and time.time() - hit[0] < 1800:
        return hit[1]
    from qiskit_aer import AerSimulator

    sim = AerSimulator.from_backend(ibm.get_backend(name))
    _noise_cache[name] = (time.time(), sim)
    return sim


def _execute(jid: str, parsed: list) -> None:
    with _lock:
        job = _jobs[jid]
    if jid in _cancel_flags:
        return
    try:
        measured = []
        auto = False
        for qc in parsed:
            qc2, added = circuits.ensure_measured(qc)
            auto = auto or added
            measured.append(qc2)
        _touch(job, started=time.time(), auto_measured=auto)
        kind = job["kind"]
        if kind == "simulator":
            _touch(job, status="RUNNING")
            try:
                from qiskit import transpile
                from qiskit_aer import AerSimulator
                from qiskit_aer.primitives import SamplerV2 as AerSampler

                runnable = transpile(measured, AerSimulator(), optimization_level=0)
                res = AerSampler().run(runnable, shots=job["shots"]).result()
            except ImportError:
                from qiskit.primitives import StatevectorSampler

                res = StatevectorSampler().run(measured, shots=job["shots"]).result()
            _finish(job, _counts_from_result(res, job["memory"]))
        elif kind == "noisy":
            from qiskit.transpiler import generate_preset_pass_manager
            from qiskit_aer.primitives import SamplerV2 as AerSampler

            _touch(job, status="TRANSPILING")
            sim = _noisy_backend(job["backend"][6:])
            pm = generate_preset_pass_manager(optimization_level=job["optimization_level"], backend=sim)
            isa = pm.run(measured)
            _touch(job, transpiled=circuits.isa_stats(isa[0]), status="RUNNING")
            sampler = AerSampler(options={"backend_options": {"noise_model": sim.options.noise_model}})
            res = sampler.run(isa, shots=job["shots"]).result()
            _finish(job, _counts_from_result(res, job["memory"]))
        else:
            _run_qpu(job, measured)
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        msg = str(exc).strip().splitlines()[0][:500] if str(exc).strip() else exc.__class__.__name__
        _touch(job, status="ERROR", error=msg, finished=time.time())
        events.log("jobs", f"Job {jid} failed: {msg}", "error")
        events.notify(f"Job failed: {job['name']}", msg, "error", app="jobs", data={"job": jid})


def _run_qpu(job: dict, measured: list) -> None:
    from qiskit.transpiler import generate_preset_pass_manager
    from qiskit_ibm_runtime import SamplerV2 as Sampler

    _touch(job, status="TRANSPILING")
    backend = ibm.get_backend(job["backend"])
    if backend.name != job["backend"]:
        _touch(job, backend_name=backend.name)
    pm = generate_preset_pass_manager(optimization_level=job["optimization_level"], backend=backend)
    isa = pm.run(measured)
    _touch(job, transpiled=circuits.isa_stats(isa[0]), status="VALIDATING")
    if job["id"] in _cancel_flags:
        return
    sampler = Sampler(mode=backend)
    sampler.options.default_shots = job["shots"]
    try:
        sampler.options.environment.job_tags = ["QuantumOS", f"qos:{job['id']}"]
    except Exception:
        pass
    rj = sampler.run(isa, shots=job["shots"])
    with _lock:
        _remote[job["id"]] = rj
    _touch(job, ibm_job_id=rj.job_id(), status="QUEUED", backend_name=backend.name)
    events.log("jobs", f"Job {job['id']} submitted to {backend.name}: IBM job {rj.job_id()}")
    events.notify("Sent to quantum computer", f"'{job['name']}' queued on {backend.name}", "info", app="jobs", data={"job": job["id"]})
    ibm.invalidate("usage")


def _finish(job: dict, results: list[dict], usage: float | None = None) -> None:
    _touch(job, status="DONE", results=results, finished=time.time(), usage_seconds=usage, queue_position=None)
    top = max(results[0]["counts"].items(), key=lambda kv: kv[1])[0] if results and results[0]["counts"] else "-"
    events.log("jobs", f"Job {job['id']} done on {job['backend_name']}; top outcome |{top}>")
    events.notify(f"Job complete: {job['name']}", f"{job['backend_name']} • most frequent |{top}⟩", "success", app="jobs", data={"job": job["id"]})


def _usage_of(rj) -> float | None:
    try:
        u = rj.metrics().get("usage") or {}
        val = u.get("quantum_seconds", u.get("qpu_charge_time_seconds", u.get("seconds")))
        if val is not None:
            return float(val)
    except Exception:
        pass
    try:
        return float(rj.usage())
    except Exception:
        return None


def _backfill_usage() -> None:
    with _lock:
        todo = [j for j in _jobs.values() if j.get("ibm_job_id") and j["status"] == "DONE" and j.get("usage_seconds") is None and not j.get("_usage_checked")]
    for job in todo[:3]:
        job["_usage_checked"] = True
        try:
            usage = _usage_of(ibm.service().job(job["ibm_job_id"]))
            if usage is not None:
                _touch(job, usage_seconds=usage)
        except Exception:
            pass


def _poll_once() -> None:
    with _lock:
        active = [j for j in _jobs.values() if j.get("ibm_job_id") and j["status"] not in FINAL]
    if ibm.connected():
        _backfill_usage()
    if not active or not ibm.connected():
        return
    for job in active:
        jid = job["id"]
        try:
            rj = _remote.get(jid)
            if rj is None:
                rj = ibm.service().job(job["ibm_job_id"])
                with _lock:
                    _remote[jid] = rj
            st = str(rj.status())
            if st == "DONE":
                res = rj.result()
                usage = _usage_of(rj)
                if job.get("shots") is None:
                    try:
                        job["shots"] = int(sum(res[0].join_data().get_counts().values()))
                        job["num_circuits"] = len(res)
                    except Exception:
                        pass
                _finish(job, _counts_from_result(res, job.get("memory", False)), usage)
                ibm.invalidate("usage")
                with _lock:
                    _remote.pop(jid, None)
            elif st in ("ERROR", "CANCELLED"):
                err = None
                if st == "ERROR":
                    try:
                        err = rj.error_message()
                    except Exception:
                        err = "Job failed on IBM Quantum."
                _touch(job, status=st, error=err, finished=time.time())
                if st == "ERROR":
                    events.notify(f"Job failed: {job['name']}", (err or "")[:200], "error", app="jobs", data={"job": jid})
                with _lock:
                    _remote.pop(jid, None)
            else:
                changes: dict[str, Any] = {}
                if st != job["status"]:
                    changes["status"] = st
                if time.time() - job.get("_metrics_at", 0) > 20:
                    job["_metrics_at"] = time.time()
                    try:
                        m = rj.metrics()
                        pos = m.get("position_in_queue")
                        est = m.get("estimated_start_time")
                        if pos != job.get("queue_position") or est != job.get("estimated_start"):
                            changes["queue_position"] = pos
                            changes["estimated_start"] = est
                    except Exception:
                        pass
                if changes:
                    _touch(job, **changes)
        except Exception as exc:  # noqa: BLE001
            events.log("jobs", f"Polling {jid} failed: {exc}", "warn")


def _poller() -> None:
    while True:
        try:
            _poll_once()
        except Exception:
            traceback.print_exc()
        time.sleep(4)


def start() -> None:
    load()
    threading.Thread(target=_saver, daemon=True, name="job-saver").start()
    threading.Thread(target=_poller, daemon=True, name="job-poller").start()


def stats() -> dict:
    with _lock:
        js = list(_jobs.values())
    by_status: dict[str, int] = {}
    for j in js:
        by_status[j["status"]] = by_status.get(j["status"], 0) + 1
    qpu_seconds = sum(j.get("usage_seconds") or 0 for j in js)
    return {
        "total": len(js),
        "active": sum(1 for j in js if j["status"] not in FINAL),
        "by_status": by_status,
        "qpu_jobs": sum(1 for j in js if j["kind"] == "qpu"),
        "qpu_seconds_recorded": qpu_seconds,
    }
