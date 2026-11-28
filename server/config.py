"""QuantumOS configuration: paths, persisted settings, IBM key loading."""
from __future__ import annotations

import json
import secrets
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
DATA = ROOT / "data"
HOME = DATA / "home"
CONFIG_FILE = DATA / "config.json"
JOBS_FILE = DATA / "jobs.json"
KEY_FILE = ROOT / "ibm api key.txt"

OS_NAME = "QuantumOS"
OS_VERSION = "1.0.0"
OS_CODENAME = "Superposition"

HOST = "127.0.0.1"
PORT = 8642

# Per-boot session token. The web shell receives it inside index.html; every
# API call must present it, so other web pages cannot drive the local kernel.
SESSION_TOKEN = secrets.token_urlsafe(32)
BOOT_TIME = time.time()

DEFAULTS: dict = {
    "user_name": "Quantum User",
    "theme": "dark",
    "accent": "#22d3ee",
    "wallpaper": "quantum-field",
    "transparency": True,
    "notifications": True,
    "default_backend": "simulator",
    "default_shots": 1024,
    "optimization_level": 2,
    "ibm_channel": "ibm_quantum_platform",
    "ibm_instance": "",
    "ibm_token": "",  # empty -> read from KEY_FILE
    "qpu_confirm": True,
    "first_boot": True,
    "pinned": ["explorer", "composer", "devices", "jobs", "terminal"],
}

_lock = threading.RLock()
_settings: dict | None = None


def ensure_dirs() -> None:
    DATA.mkdir(parents=True, exist_ok=True)
    HOME.mkdir(parents=True, exist_ok=True)


def load_settings() -> dict:
    global _settings
    with _lock:
        if _settings is None:
            ensure_dirs()
            data = {}
            if CONFIG_FILE.exists():
                try:
                    data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
                except Exception:
                    data = {}
            _settings = {**DEFAULTS, **data}
        return dict(_settings)


def save_settings(update: dict) -> dict:
    global _settings
    with _lock:
        cur = load_settings()
        for k, v in update.items():
            if k in DEFAULTS:
                cur[k] = v
        _settings = cur
        tmp = CONFIG_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(cur, indent=2), encoding="utf-8")
        tmp.replace(CONFIG_FILE)
        return dict(cur)


def get_ibm_token() -> str:
    s = load_settings()
    if s.get("ibm_token"):
        return s["ibm_token"].strip()
    if KEY_FILE.exists():
        return KEY_FILE.read_text(encoding="utf-8-sig").strip()
    return ""


def mask(token: str) -> str:
    if not token:
        return ""
    if len(token) <= 8:
        return "•" * len(token)
    return "•" * 10 + token[-4:]


def public_settings() -> dict:
    s = load_settings()
    tok = get_ibm_token()
    s["ibm_token"] = mask(tok)
    s["ibm_token_source"] = "settings" if load_settings().get("ibm_token") else ("key file" if tok else "none")
    return s
