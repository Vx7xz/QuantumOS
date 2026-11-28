"""Kernel event bus: thread-safe publish, asyncio subscribers (WebSocket clients)."""
from __future__ import annotations

import asyncio
import threading
import time
from collections import deque

_loop: asyncio.AbstractEventLoop | None = None
_subs: set[asyncio.Queue] = set()
_lock = threading.Lock()
LOG: deque = deque(maxlen=500)  # kernel log ring buffer (dmesg)


def bind_loop(loop: asyncio.AbstractEventLoop) -> None:
    global _loop
    _loop = loop


def subscribe() -> asyncio.Queue:
    q: asyncio.Queue = asyncio.Queue(maxsize=1000)
    with _lock:
        _subs.add(q)
    return q


def unsubscribe(q: asyncio.Queue) -> None:
    with _lock:
        _subs.discard(q)


def _deliver(evt: dict) -> None:
    with _lock:
        subs = list(_subs)
    for q in subs:
        try:
            q.put_nowait(evt)
        except asyncio.QueueFull:
            pass


def publish(evt_type: str, **payload) -> None:
    evt = {"type": evt_type, "ts": time.time(), **payload}
    loop = _loop
    if loop is None or loop.is_closed():
        return
    try:
        loop.call_soon_threadsafe(_deliver, evt)
    except RuntimeError:
        pass


def log(source: str, message: str, level: str = "info") -> None:
    entry = {"ts": time.time(), "source": source, "level": level, "message": message}
    LOG.append(entry)
    publish("log", entry=entry)


def notify(title: str, body: str = "", kind: str = "info", app: str | None = None, data: dict | None = None) -> None:
    publish("notify", title=title, body=body, kind=kind, app=app, data=data or {})
