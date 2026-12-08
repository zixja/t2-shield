#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (C) 2026 Zix | T2 Development
"""Assemble and zip the browser packages from ./src + ./manifests.

  packages/t2-shield-chromium-<ver>.zip   Chrome, Edge, Brave, Opera, Vivaldi
  packages/t2-shield-firefox-<ver>.zip    Firefox 113+
  packages/t2-shield-source-<ver>.zip     full source (without downloaded lists)
  packages/chromium/ , packages/firefox/  unpacked folders (load-unpacked / about:debugging)

Developed by Zix - T2 Development
"""
import json, pathlib, shutil, zipfile, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, MAN, PKG = ROOT / "src", ROOT / "manifests", ROOT / "packages"
EXTRA_FILES = ["README.md", "THIRD_PARTY_NOTICES.md", "LICENSE", "PRIVACY.md", "LICENSES/GPL-3.0.txt"]
FIXED_TIME = (2026, 12, 8, 0, 0, 0)  # reproducible zips


def merge(a, b):
    out = dict(a)
    out.update(b)
    return out


def zip_dir(src_dir, zip_path, prefix=""):
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for p in sorted(src_dir.rglob("*")):
            if p.is_file():
                zi = zipfile.ZipInfo((prefix + p.relative_to(src_dir).as_posix()), FIXED_TIME)
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.external_attr = 0o644 << 16
                z.writestr(zi, p.read_bytes())


def build_target(name, version):
    common = json.loads((MAN / "common.json").read_text())
    manifest = merge(common, json.loads((MAN / f"{name}.json").read_text()))
    out = PKG / name
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(SRC, out)
    for f in EXTRA_FILES:
        if (ROOT / f).exists():
            (out / f).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / f, out / f)
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    zip_path = PKG / f"t2-shield-{name}-{version}.zip"
    zip_dir(out, zip_path)
    print("built", zip_path.name, f"{zip_path.stat().st_size:,} bytes")
    return zip_path


def build_source(version):
    zip_path = PKG / f"t2-shield-source-{version}.zip"
    skip_dirs = {"lists", "packages", "node_modules", ".git", "__pycache__", "test-results", "keys"}
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for p in sorted(ROOT.rglob("*")):
            rel = p.relative_to(ROOT)
            if not p.is_file() or any(part in skip_dirs for part in rel.parts) or p.suffix in (".pem", ".crx"):
                continue
            zi = zipfile.ZipInfo("t2-shield/" + rel.as_posix(), FIXED_TIME)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            z.writestr(zi, p.read_bytes())
    print("built", zip_path.name, f"{zip_path.stat().st_size:,} bytes")


def main():
    PKG.mkdir(exist_ok=True)
    version = json.loads((MAN / "common.json").read_text())["version"]
    for old in PKG.glob("*.zip"):
        old.unlink()
    for t in ("chromium", "firefox"):
        build_target(t, version)
    build_source(version)


if __name__ == "__main__":
    main()
