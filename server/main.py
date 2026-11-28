"""QuantumOS kernel: HTTP/WebSocket API + desktop shell host."""
from __future__ import annotations

import asyncio
import base64
import json
import os
import sys
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Body, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import algorithms, circuits, config, events, ibm, jobs, lab, shell, sysinfo, vfs

app = FastAPI(title="QuantumOS Kernel", version=config.OS_VERSION, docs_url=None, redoc_url=None)
_server = None  # uvicorn.Server, set by run()
ALLOWED_HOSTS = {f"127.0.0.1:{config.PORT}", f"localhost:{config.PORT}", "127.0.0.1", "localhost"}


# ---------------------------------------------------------------- security
@app.middleware("http")
async def guard(request: Request, call_next):
    host = request.headers.get("host", "")
    if host not in ALLOWED_HOSTS:
        return JSONResponse({"detail": "Host not allowed"}, status_code=403)
    path = request.url.path
    if path.startswith("/api/") and path != "/api/ping":
        tok = request.headers.get("x-qos-token") or request.query_params.get("token")
        if tok != config.SESSION_TOKEN:
            return JSONResponse({"detail": "Invalid session token. Reload QuantumOS."}, status_code=401)
    resp = await call_next(request)
    if path == "/" or path.endswith(".html"):
        resp.headers["Cache-Control"] = "no-store"
    elif not path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-cache"  # always revalidate so updates load
    return resp


def _err(status: int, exc: Exception) -> JSONResponse:
    body: dict = {"detail": str(exc) or exc.__class__.__name__}
    if isinstance(exc, circuits.CircuitError) and exc.line:
        body["line"] = exc.line
    return JSONResponse(body, status_code=status)


@app.exception_handler(vfs.FSError)
async def _fs_err(_r, exc):
    return _err(400, exc)


@app.exception_handler(circuits.CircuitError)
async def _c_err(_r, exc):
    return _err(400, exc)


@app.exception_handler(ValueError)
async def _v_err(_r, exc):
    return _err(400, exc)


@app.exception_handler(RuntimeError)
async def _rt_err(_r, exc):
    return _err(503, exc)


# ---------------------------------------------------------------- shell host
@app.get("/", response_class=HTMLResponse)
def index():
    html = (config.WEB / "index.html").read_text(encoding="utf-8")
    return HTMLResponse(html.replace("__QOS_TOKEN__", config.SESSION_TOKEN))


@app.get("/api/ping")
def ping():
    return {"ok": True, "os": config.OS_NAME, "version": config.OS_VERSION}


@app.get("/api/boot")
def boot():
    return {
        "info": sysinfo.info(),
        "settings": config.public_settings(),
        "ibm": ibm.status(),
        "jobs": jobs.stats(),
        "log": list(events.LOG)[-40:],
    }


@app.get("/api/sys/info")
def sys_info():
    return sysinfo.info()


@app.get("/api/sys/perf")
def sys_perf():
    return sysinfo.perf() | {"jobs": jobs.stats()}


@app.get("/api/sys/log")
def sys_log(n: int = 200):
    return list(events.LOG)[-n:]


@app.get("/api/sys/threads")
def sys_threads():
    return [{"name": t.name, "id": t.native_id, "daemon": t.daemon, "alive": t.is_alive()} for t in threading.enumerate()]


@app.post("/api/power/{action}")
def power(action: str):
    if action != "shutdown":
        raise HTTPException(400, "Unknown power action")
    events.log("kernel", "Shutdown requested from desktop")

    def stop():
        time.sleep(0.6)
        if _server is not None:
            _server.should_exit = True
        else:
            os._exit(0)

    threading.Thread(target=stop, daemon=True).start()
    return {"ok": True}


# ---------------------------------------------------------------- settings
@app.get("/api/settings")
def get_settings():
    return config.public_settings()


@app.post("/api/settings")
def set_settings(body: dict = Body(...)):
    body = dict(body)
    body.pop("ibm_token", None)  # token goes through /api/ibm/connect only
    config.save_settings(body)
    events.publish("settings", settings=config.public_settings())
    return config.public_settings()


# ---------------------------------------------------------------- IBM Quantum
@app.get("/api/ibm/status")
def ibm_status():
    return ibm.status()


@app.post("/api/ibm/connect")
def ibm_connect(body: dict = Body(default={})):
    token = (body.get("token") or "").strip() or None
    instance = body.get("instance")
    if instance is not None:
        config.save_settings({"ibm_instance": instance.strip()})
    if body.get("channel"):
        config.save_settings({"ibm_channel": body["channel"]})
    st = ibm.connect(token=token, instance=instance.strip() if isinstance(instance, str) and instance.strip() else None)
    if token and st["state"] == "connected" and body.get("save", True):
        config.save_settings({"ibm_token": token})
    return st | {"settings": config.public_settings()}


@app.get("/api/ibm/backends")
def ibm_backends(refresh: bool = False):
    return ibm.list_backends(refresh=refresh)


@app.get("/api/ibm/backends/{name}")
def ibm_backend(name: str, refresh: bool = False):
    return ibm.backend_detail(name, refresh=refresh)


@app.get("/api/ibm/usage")
def ibm_usage(refresh: bool = False):
    return ibm.usage(refresh=refresh)


@app.get("/api/ibm/jobs")
def ibm_jobs(limit: int = 30):
    return ibm.remote_jobs(limit=limit)


@app.post("/api/ibm/jobs/{ibm_job_id}/import")
def ibm_import(ibm_job_id: str):
    return jobs.import_remote(ibm_job_id)


@app.post("/api/ibm/transpile")
def ibm_transpile(body: dict = Body(...)):
    backend = body.get("backend")
    if not backend:
        raise ValueError("backend required")
    target = jobs._noisy_backend(backend[6:]) if backend.startswith("noisy:") else ibm.get_backend(backend)  # noqa: SLF001
    return circuits.transpile_stats(body.get("qasm", ""), target, int(body.get("optimization_level", 2)))


# ---------------------------------------------------------------- circuits & jobs
@app.post("/api/circuit/analyze")
def circuit_analyze(body: dict = Body(...)):
    return circuits.analyze(body.get("qasm", ""))


@app.post("/api/circuit/import")
def circuit_import(body: dict = Body(...)):
    return circuits.import_for_composer(body.get("qasm", ""))


@app.post("/api/run")
def run(body: dict = Body(...)):
    sources = body.get("circuits") or body.get("qasm")
    return jobs.submit(
        sources,
        backend=body.get("backend") or config.load_settings().get("default_backend", "simulator"),
        shots=int(body.get("shots") or config.load_settings().get("default_shots", 1024)),
        name=body.get("name"),
        source=body.get("source", "app"),
        optimization_level=body.get("optimization_level"),
        memory=bool(body.get("memory", False)),
        meta=body.get("meta"),
    )


@app.get("/api/jobs")
def list_jobs():
    return jobs.list_jobs()


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    j = jobs.get(job_id)
    if not j:
        raise HTTPException(404, "Job not found")
    return j


@app.post("/api/jobs/{job_id}/cancel")
def cancel_job(job_id: str):
    try:
        return jobs.cancel(job_id)
    except KeyError:
        raise HTTPException(404, "Job not found") from None


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: str):
    return {"deleted": jobs.delete(job_id)}


# ---------------------------------------------------------------- algorithms
@app.get("/api/algorithms")
def algo_list():
    return algorithms.catalog()


@app.post("/api/algorithms/{aid}")
def algo_build(aid: str, body: dict = Body(default={})):
    try:
        src = algorithms.build(aid, body.get("params") or {})
    except KeyError:
        raise HTTPException(404, "Unknown algorithm") from None
    qc = circuits.parse(src)
    return {"qasm": src, "drawing": circuits.draw(qc, fold=110), "num_qubits": qc.num_qubits, "depth": qc.depth()}


# ---------------------------------------------------------------- file system
@app.get("/api/fs/list")
def fs_list(path: str = "/"):
    return {"path": vfs.norm(path), "items": vfs.listdir(path)}


@app.get("/api/fs/stat")
def fs_stat(path: str):
    return vfs.stat(path)


@app.get("/api/fs/read")
def fs_read(path: str):
    return {"path": vfs.norm(path), "content": vfs.read(path)}


@app.get("/api/fs/download")
def fs_download(path: str):
    rp = vfs.real(path)
    if not rp.is_file():
        raise HTTPException(404, "Not found")
    return FileResponse(rp, filename=rp.name)


@app.post("/api/fs/write")
def fs_write(body: dict = Body(...)):
    content = body.get("content", "")
    if body.get("base64"):
        content = base64.b64decode(content)
    return vfs.write(body["path"], content, overwrite=body.get("overwrite", True))


@app.post("/api/fs/mkdir")
def fs_mkdir(body: dict = Body(...)):
    return vfs.mkdir(body["path"])


@app.post("/api/fs/move")
def fs_move(body: dict = Body(...)):
    return vfs.move(body["src"], body["dst"])


@app.post("/api/fs/copy")
def fs_copy(body: dict = Body(...)):
    return vfs.copy(body["src"], body["dst"])


@app.post("/api/fs/delete")
def fs_delete(body: dict = Body(...)):
    vfs.remove(body["path"])
    return {"ok": True}


@app.post("/api/fs/empty-trash")
def fs_empty_trash():
    return {"removed": vfs.empty_trash()}


@app.get("/api/fs/usage")
def fs_usage():
    return vfs.disk_usage()


# ---------------------------------------------------------------- shell & lab
@app.post("/api/shell")
def shell_exec(body: dict = Body(...)):
    return shell.run_line(body.get("line", ""), body.get("cwd", "/"))


@app.post("/api/shell/complete")
def shell_complete(body: dict = Body(...)):
    return {"matches": shell.complete(body.get("line", ""), body.get("cwd", "/"))}


@app.post("/api/lab/exec")
def lab_exec(body: dict = Body(...)):
    return lab.execute(body.get("session", "default"), body.get("code", ""))


@app.post("/api/lab/reset")
def lab_reset(body: dict = Body(...)):
    lab.reset(body.get("session", "default"))
    return {"ok": True}


# ---------------------------------------------------------------- events
@app.websocket("/api/events")
async def ws_events(ws: WebSocket, token: str = Query("")):
    host = ws.headers.get("host", "")
    if token != config.SESSION_TOKEN or host not in ALLOWED_HOSTS:
        await ws.close(code=4401)
        return
    await ws.accept()
    q = events.subscribe()
    try:
        await ws.send_text(json.dumps({"type": "hello", "ibm": ibm.status()}))
        while True:
            try:
                evt = await asyncio.wait_for(q.get(), timeout=20)
                await ws.send_text(json.dumps(evt, default=str))
            except asyncio.TimeoutError:
                await ws.send_text('{"type":"ping"}')
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        events.unsubscribe(q)


# ---------------------------------------------------------------- lifecycle
def seed_home() -> None:
    home = config.HOME
    first = not any(home.iterdir()) if home.exists() else True
    for d in ("Circuits", "Results", "Documents", "Lab", "Trash"):
        (home / d).mkdir(parents=True, exist_ok=True)
    if not first:
        return
    for fname, (aid, params) in algorithms.SAMPLES.items():
        (home / "Circuits" / fname).write_text(algorithms.build(aid, params), encoding="utf-8")
    (home / "Documents" / "Welcome.txt").write_text(
        f"Welcome to {config.OS_NAME} {config.OS_VERSION}!\n\n"
        "This is a desktop operating environment for real quantum computers.\n"
        "Your IBM Quantum account is linked through the kernel, so every app can\n"
        "send circuits to real superconducting QPUs (Heron processors, 156 qubits).\n\n"
        "Quick start\n"
        "-----------\n"
        "1. Open Quantum Composer, drag an H gate onto q[0] and a CNOT below it.\n"
        "2. Pick a backend: 'Simulator' (instant, free), 'Noisy emulator' (free,\n"
        "   uses today's calibration data) or a real QPU such as ibm_fez.\n"
        "3. Press Run. Watch the job in Job Monitor; results arrive as a histogram.\n\n"
        "Terminal tips\n"
        "-------------\n"
        "  qpu                       list quantum processors and queues\n"
        "  run Circuits/bell.qasm -b ibm_fez -s 1000\n"
        "  jobs / job <id>           follow jobs\n"
        "  usage                     remaining QPU minutes this month\n\n"
        "Free (Open plan) accounts get 10 minutes of QPU time per month.\n"
        "A small job uses roughly 2-5 seconds.\n",
        encoding="utf-8",
    )
    (home / "Lab" / "hello_qiskit.py").write_text(
        "# Paste into Quantum Lab\n"
        "qc = QuantumCircuit(2)\n"
        "qc.h(0)\n"
        "qc.cx(0, 1)\n"
        "qc.measure_all()\n"
        "job = qos.run(qc, backend='simulator', shots=1000)\n"
        "qos.wait(job)\n",
        encoding="utf-8",
    )


@asynccontextmanager
async def _lifespan(_app):
    events.bind_loop(asyncio.get_running_loop())
    events.log("kernel", f"{config.OS_NAME} {config.OS_VERSION} kernel online on http://{config.HOST}:{config.PORT}")
    jobs.start()
    events.log("kernel", "Job scheduler and IBM job poller started")
    ibm.connect_async()
    yield
    events.log("kernel", "Kernel shutting down")


app.router.lifespan_context = _lifespan
app.mount("/", StaticFiles(directory=str(config.WEB)), name="web")


def _already_running() -> bool:
    import socket

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex((config.HOST, config.PORT)) == 0


def run(open_browser: bool = False) -> None:
    import uvicorn

    global _server
    config.ensure_dirs()
    if sys.stdout is None or sys.stderr is None:  # pythonw: no console
        log = open(config.DATA / "kernel.log", "a", encoding="utf-8", buffering=1)  # noqa: SIM115
        sys.stdout = sys.stdout or log
        sys.stderr = sys.stderr or log
    if _already_running():
        print(f"{config.OS_NAME} is already running; opening a window.")
        if open_browser:
            _open_window(delay=0)
        return
    seed_home()
    cfg = uvicorn.Config(app, host=config.HOST, port=config.PORT, log_level="warning", access_log=False)
    _server = uvicorn.Server(cfg)
    if open_browser:
        threading.Thread(target=_open_window, daemon=True).start()
    print(f"{config.OS_NAME} kernel listening on http://{config.HOST}:{config.PORT}")
    _server.run()


def _open_window(delay: float = 1.2) -> None:
    import subprocess
    import webbrowser

    time.sleep(delay)
    url = f"http://{config.HOST}:{config.PORT}/"
    candidates = [
        os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
        os.path.expandvars(r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"),
        os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
        os.path.expandvars(r"%LocalAppData%\Google\Chrome\Application\chrome.exe"),
    ]
    for exe in candidates:
        if Path(exe).exists():
            profile = config.DATA / "browser-profile"
            subprocess.Popen([exe, f"--app={url}", "--start-maximized", f"--user-data-dir={profile}", "--no-first-run"])
            return
    webbrowser.open(url)


if __name__ == "__main__":
    run(open_browser="--open" in sys.argv)
