"""Host + kernel information for Task Manager / About."""
from __future__ import annotations

import os
import platform
import threading
import time
from importlib import metadata

from . import config

try:
    import psutil
except ImportError:  # pragma: no cover
    psutil = None


def _ver(pkg: str) -> str:
    try:
        return metadata.version(pkg)
    except Exception:
        return "-"


_VERSIONS = {p: _ver(p) for p in ("qiskit", "qiskit-ibm-runtime", "qiskit-aer", "fastapi", "uvicorn", "numpy")}


def info() -> dict:
    host = {"os": f"{platform.system()} {platform.release()}", "node": platform.node(), "cpu_count": os.cpu_count() or 1, "machine": platform.machine()}
    if psutil:
        vm = psutil.virtual_memory()
        host.update(mem_total_gb=vm.total / 2**30, mem_used_gb=(vm.total - vm.available) / 2**30)
    else:
        host.update(mem_total_gb=0.0, mem_used_gb=0.0)
    return {
        "os_name": config.OS_NAME,
        "os_version": config.OS_VERSION,
        "codename": config.OS_CODENAME,
        "python": platform.python_version(),
        "qiskit": _VERSIONS["qiskit"],
        "qiskit_ibm_runtime": _VERSIONS["qiskit-ibm-runtime"],
        "qiskit_aer": _VERSIONS["qiskit-aer"],
        "fastapi": _VERSIONS["fastapi"],
        "numpy": _VERSIONS["numpy"],
        "uptime": time.time() - config.BOOT_TIME,
        "boot_time": config.BOOT_TIME,
        "host": host,
    }


def perf() -> dict:
    d: dict = {"ts": time.time(), "threads": threading.active_count()}
    if psutil:
        p = psutil.Process()
        vm = psutil.virtual_memory()
        d.update(
            cpu=psutil.cpu_percent(interval=None),
            cpu_per_core=psutil.cpu_percent(interval=None, percpu=True),
            mem_percent=vm.percent,
            mem_used_gb=(vm.total - vm.available) / 2**30,
            mem_total_gb=vm.total / 2**30,
            kernel_rss_mb=p.memory_info().rss / 2**20,
            kernel_cpu=p.cpu_percent(interval=None) / (os.cpu_count() or 1),
        )
        try:
            net = psutil.net_io_counters()
            d.update(net_sent=net.bytes_sent, net_recv=net.bytes_recv)
        except Exception:
            pass
    return d
