#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (C) 2026 Zix | T2 Development
"""Download the upstream filter lists into ./lists (developer-time only).

The extension itself never downloads anything; rulesets are generated here,
reviewed, and shipped inside the package.
Developed by Zix - T2 Development
"""
import pathlib, urllib.request

LISTS = {
    "easylist.txt": "https://easylist.to/easylist/easylist.txt",
    "easyprivacy.txt": "https://easylist.to/easylist/easyprivacy.txt",
    "peterlowe.txt": "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=nohtml&showintro=0&mimetype=plaintext",
}

def main():
    out = pathlib.Path(__file__).resolve().parent.parent / "lists"
    out.mkdir(exist_ok=True)
    for name, url in LISTS.items():
        req = urllib.request.Request(url, headers={"User-Agent": "t2-shield-list-fetch/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        (out / name).write_bytes(data)
        print(f"{name}: {len(data):,} bytes")

if __name__ == "__main__":
    main()
