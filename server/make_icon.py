"""Generate assets/quantumos.ico (pure Python, no imaging libraries)."""
from __future__ import annotations

import math
import struct
from pathlib import Path

C1 = (34, 211, 238)   # cyan
C2 = (167, 139, 250)  # violet
BG = (11, 16, 32)


def _render(size: int, ss: int = 4) -> list[tuple[int, int, int, int]]:
    n = size * ss
    acc = [[0.0, 0.0, 0.0, 0.0] for _ in range(size * size)]
    cx = cy = n / 2
    radius_bg = n * 0.22
    for y in range(n):
        for x in range(n):
            # rounded square background
            dx = max(abs(x + 0.5 - cx) - (n / 2 - radius_bg), 0)
            dy = max(abs(y + 0.5 - cy) - (n / 2 - radius_bg), 0)
            if math.hypot(dx, dy) > radius_bg:
                continue
            col = list(BG)
            px, py = (x + 0.5 - cx) / n, (y + 0.5 - cy) / n
            t = (px + py + 1) / 2
            grad = [C1[i] + (C2[i] - C1[i]) * t for i in range(3)]
            r = math.hypot(px, py)
            # orbit ellipse rotated -30deg
            a = math.radians(-30)
            ex = px * math.cos(a) + py * math.sin(a)
            ey = -px * math.sin(a) + py * math.cos(a)
            ell = math.hypot(ex / 0.42, ey / 0.15)
            on = False
            if abs(r - 0.21) < 0.045:
                on = True
            elif abs(ell - 1) < 0.09 and r > 0.2:
                on = True
                grad = [g * 0.75 + b * 0.25 for g, b in zip(grad, BG)]
            # handle of the "Q"
            hx, hy = px - 0.15, py - 0.15
            if -0.02 < hx < 0.16 and abs(hx - hy) < 0.05 and hx > -0.02:
                on = True
            if r < 0.06:
                col = [255, 255, 255]
            elif on:
                col = grad
            cell = acc[(y // ss) * size + (x // ss)]
            for i in range(3):
                cell[i] += col[i]
            cell[3] += 255
    k = ss * ss
    out = []
    for c in acc:
        alpha = c[3] / k
        if c[3] == 0:
            out.append((0, 0, 0, 0))
        else:
            cov = c[3] / 255
            out.append((int(c[0] / cov), int(c[1] / cov), int(c[2] / cov), int(alpha)))
    return out


def _bmp_entry(size: int) -> bytes:
    px = _render(size)
    header = struct.pack("<IiiHHIIiiII", 40, size, size * 2, 1, 32, 0, size * size * 4, 0, 0, 0, 0)
    rows = []
    for y in range(size - 1, -1, -1):
        row = b"".join(struct.pack("BBBB", b, g, r, a) for (r, g, b, a) in px[y * size:(y + 1) * size])
        rows.append(row)
    mask_row = ((size + 31) // 32) * 4
    return header + b"".join(rows) + b"\x00" * mask_row * size


def build(path: Path) -> Path:
    sizes = [16, 32, 48, 64]
    images = [_bmp_entry(s) for s in sizes]
    out = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    for s, img in zip(sizes, images):
        out += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(img), offset)
        offset += len(img)
    out += b"".join(images)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(out)
    return path


if __name__ == "__main__":
    print(build(Path(__file__).resolve().parent.parent / "assets" / "quantumos.ico"))
