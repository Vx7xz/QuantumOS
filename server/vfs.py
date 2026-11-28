"""Virtual file system rooted at data/home. All paths are POSIX-style, '/' = home root."""
from __future__ import annotations

import shutil
import time
from pathlib import Path, PurePosixPath

from . import config

TEXT_LIMIT = 5 * 1024 * 1024


class FSError(Exception):
    pass


def norm(path: str, cwd: str = "/") -> str:
    p = (path or "").replace("\\", "/").strip()
    if p.startswith("~"):
        p = "/" + p[1:].lstrip("/")
    if not p.startswith("/"):
        p = (cwd.rstrip("/") or "") + "/" + p
    parts: list[str] = []
    for seg in p.split("/"):
        if seg in ("", "."):
            continue
        if seg == "..":
            if parts:
                parts.pop()
            continue
        parts.append(seg)
    return "/" + "/".join(parts)


def real(path: str) -> Path:
    vp = norm(path)
    rp = (config.HOME / vp.lstrip("/")).resolve()
    home = config.HOME.resolve()
    if rp != home and home not in rp.parents:
        raise FSError("Access denied: path escapes home directory.")
    return rp


def _entry(rp: Path, vpath: str) -> dict:
    st = rp.stat()
    return {
        "name": rp.name if vpath != "/" else "/",
        "path": vpath,
        "type": "dir" if rp.is_dir() else "file",
        "size": st.st_size if rp.is_file() else None,
        "modified": st.st_mtime,
        "ext": rp.suffix.lower().lstrip(".") if rp.is_file() else "",
    }


def listdir(path: str = "/") -> list[dict]:
    rp = real(path)
    if not rp.exists():
        raise FSError(f"No such directory: {norm(path)}")
    if not rp.is_dir():
        raise FSError(f"Not a directory: {norm(path)}")
    base = norm(path)
    out = [_entry(c, (base.rstrip("/") + "/" + c.name)) for c in rp.iterdir() if not c.name.startswith(".~")]
    out.sort(key=lambda e: (e["type"] != "dir", e["name"].lower()))
    return out


def stat(path: str) -> dict:
    rp = real(path)
    if not rp.exists():
        raise FSError(f"No such file or directory: {norm(path)}")
    return _entry(rp, norm(path))


def exists(path: str) -> bool:
    try:
        return real(path).exists()
    except FSError:
        return False


def is_dir(path: str) -> bool:
    try:
        return real(path).is_dir()
    except FSError:
        return False


def read(path: str) -> str:
    rp = real(path)
    if not rp.is_file():
        raise FSError(f"No such file: {norm(path)}")
    if rp.stat().st_size > TEXT_LIMIT:
        raise FSError("File too large to open as text.")
    return rp.read_text(encoding="utf-8", errors="replace")


def read_bytes(path: str) -> bytes:
    rp = real(path)
    if not rp.is_file():
        raise FSError(f"No such file: {norm(path)}")
    return rp.read_bytes()


def write(path: str, content: str | bytes, overwrite: bool = True) -> dict:
    rp = real(path)
    if rp.is_dir():
        raise FSError("A directory with that name exists.")
    if rp.exists() and not overwrite:
        raise FSError("File already exists.")
    rp.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(content, bytes):
        rp.write_bytes(content)
    else:
        rp.write_text(content, encoding="utf-8", newline="\n")
    return _entry(rp, norm(path))


def mkdir(path: str) -> dict:
    rp = real(path)
    if rp.exists():
        raise FSError("Already exists.")
    rp.mkdir(parents=True)
    return _entry(rp, norm(path))


def remove(path: str) -> None:
    vp = norm(path)
    if vp == "/":
        raise FSError("Refusing to delete home directory.")
    rp = real(vp)
    if not rp.exists():
        raise FSError(f"No such file or directory: {vp}")
    # Move into Trash instead of hard delete, unless already in Trash.
    if not vp.startswith("/Trash"):
        trash = real("/Trash")
        trash.mkdir(exist_ok=True)
        target = trash / rp.name
        if target.exists():
            target = trash / f"{rp.stem}-{int(time.time())}{rp.suffix}"
        shutil.move(str(rp), str(target))
        return
    if rp.is_dir():
        shutil.rmtree(rp)
    else:
        rp.unlink()


def empty_trash() -> int:
    trash = real("/Trash")
    if not trash.exists():
        return 0
    n = 0
    for c in trash.iterdir():
        if c.is_dir():
            shutil.rmtree(c)
        else:
            c.unlink()
        n += 1
    return n


def move(src: str, dst: str) -> dict:
    rs, rd = real(src), real(dst)
    if not rs.exists():
        raise FSError(f"No such file or directory: {norm(src)}")
    if norm(src) == "/":
        raise FSError("Cannot move home directory.")
    if rd.is_dir():
        rd = rd / rs.name
        dst = norm(dst).rstrip("/") + "/" + rs.name
    if rd.exists():
        raise FSError("Destination already exists.")
    shutil.move(str(rs), str(rd))
    return _entry(rd, norm(dst))


def copy(src: str, dst: str) -> dict:
    rs, rd = real(src), real(dst)
    if not rs.exists():
        raise FSError(f"No such file or directory: {norm(src)}")
    if rd.is_dir():
        rd = rd / rs.name
        dst = norm(dst).rstrip("/") + "/" + rs.name
    if rd.exists():
        raise FSError("Destination already exists.")
    if rs.is_dir():
        shutil.copytree(rs, rd)
    else:
        shutil.copy2(rs, rd)
    return _entry(rd, norm(dst))


def disk_usage() -> dict:
    total = 0
    files = 0
    for p in config.HOME.rglob("*"):
        if p.is_file():
            files += 1
            total += p.stat().st_size
    du = shutil.disk_usage(config.HOME)
    return {"home_bytes": total, "home_files": files, "disk_total": du.total, "disk_free": du.free}


def tree(path: str = "/", depth: int = 3) -> list[str]:
    lines: list[str] = []

    def walk(vp: str, prefix: str, d: int):
        try:
            items = listdir(vp)
        except FSError:
            return
        for i, e in enumerate(items):
            last = i == len(items) - 1
            lines.append(prefix + ("└── " if last else "├── ") + e["name"] + ("/" if e["type"] == "dir" else ""))
            if e["type"] == "dir" and d > 1:
                walk(e["path"], prefix + ("    " if last else "│   "), d - 1)

    walk(norm(path), "", depth)
    return lines
