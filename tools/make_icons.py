#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (C) 2026 Zix | T2 Development
"""Generate the T2 Shield icons (shield in T2 lime) locally with Pillow.
Developed by Zix - T2 Development"""
import pathlib
from PIL import Image, ImageDraw

LIME = (155, 227, 42, 255)
DARK = (16, 16, 16, 255)
OUT = pathlib.Path(__file__).resolve().parent.parent / "src" / "icons"
S = 1024  # supersample canvas


def shield(scale, cx, top, w, h):
    # shield outline as polygon with curved bottom (approximated with many points)
    import math
    pts = [(cx - w / 2, top), (cx + w / 2, top), (cx + w / 2, top + h * 0.5)]
    steps = 40
    for i in range(1, steps + 1):          # right side curve to tip
        t = i / steps
        x = cx + (w / 2) * (1 - t) ** 1.0 * math.cos(t * math.pi / 2) ** 0.6
        y = top + h * 0.5 + h * 0.5 * math.sin(t * math.pi / 2) ** 1.6
        pts.append((cx + (x - cx) * 1.0, y))
    for i in range(steps - 1, -1, -1):     # mirror for left
        px, py = pts[3 + i]
        pts.append((2 * cx - px, py))
    return pts


def render():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # rounded dark tile
    d.rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * 0.22), fill=DARK)
    cx = S / 2
    outer = shield(1, cx, S * 0.14, S * 0.64, S * 0.74)
    d.polygon(outer, fill=LIME)
    inner = shield(1, cx, S * 0.22, S * 0.48, S * 0.58)
    d.polygon(inner, fill=DARK)
    # bold "T" in lime inside the shield
    bar_w, bar_h = S * 0.30, S * 0.075
    stem_w, stem_h = S * 0.085, S * 0.30
    top = S * 0.31
    d.rectangle((cx - bar_w / 2, top, cx + bar_w / 2, top + bar_h), fill=LIME)
    d.rectangle((cx - stem_w / 2, top, cx + stem_w / 2, top + stem_h), fill=LIME)
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    big = render()
    for size in (16, 32, 48, 128):
        big.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png", optimize=True)
        print("wrote", OUT / f"icon-{size}.png")

if __name__ == "__main__":
    main()
