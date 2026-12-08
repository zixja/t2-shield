#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (C) 2026 Zix | T2 Development
"""Static validation: manifests, rulesets, file references, JS syntax.
Exit code 1 on any failure.  Developed by Zix - T2 Development"""
import json, pathlib, re, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PKG = ROOT / "packages"
errors, notes = [], []

DNR_TYPES = {"block", "allow", "allowAllRequests", "upgradeScheme", "redirect", "modifyHeaders"}
RES_TYPES = {"main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest",
             "ping", "csp_report", "media", "websocket", "webtransport", "webbundle", "other"}
COND_KEYS = {"urlFilter", "regexFilter", "isUrlFilterCaseSensitive", "initiatorDomains", "excludedInitiatorDomains",
             "requestDomains", "excludedRequestDomains", "domains", "excludedDomains", "resourceTypes",
             "excludedResourceTypes", "requestMethods", "excludedRequestMethods", "domainType", "tabIds", "excludedTabIds"}
TWITCH_MODULE = "content/twitch-main.js"
DOMAIN_RE = re.compile(r"^(?:[a-z0-9-]+\.)*[a-z0-9-]+$")


def err(m): errors.append(m)


def check_ruleset(path, id_seen):
    rules = json.loads(path.read_text())
    assert isinstance(rules, list)
    for r in rules:
        rid = r.get("id")
        if not isinstance(rid, int) or rid < 1:
            err(f"{path.name}: bad id {rid}"); continue
        if rid in id_seen: err(f"{path.name}: duplicate id {rid}")
        id_seen.add(rid)
        if not isinstance(r.get("priority", 1), int) or r.get("priority", 1) < 1: err(f"{path.name}:{rid} bad priority")
        a = r.get("action", {}).get("type")
        if a not in DNR_TYPES: err(f"{path.name}:{rid} bad action {a}")
        c = r.get("condition")
        if not isinstance(c, dict) or not c: err(f"{path.name}:{rid} missing condition"); continue
        extra = set(c) - COND_KEYS
        if extra: err(f"{path.name}:{rid} unknown condition keys {extra}")
        if "urlFilter" in c and "regexFilter" in c: err(f"{path.name}:{rid} both urlFilter and regexFilter")
        if not any(k in c for k in ("urlFilter", "regexFilter", "requestDomains", "initiatorDomains",
                                    "resourceTypes", "domainType")):
            err(f"{path.name}:{rid} unconstrained rule")
        if "urlFilter" in c and (not isinstance(c["urlFilter"], str) or not c["urlFilter"] or not c["urlFilter"].isascii()):
            err(f"{path.name}:{rid} bad urlFilter")
        for k in ("resourceTypes", "excludedResourceTypes"):
            for t in c.get(k, []):
                if t not in RES_TYPES: err(f"{path.name}:{rid} bad type {t}")
        if "main_frame" in c.get("resourceTypes", []) and a == "block": err(f"{path.name}:{rid} blocks main_frame")
        if set(c.get("resourceTypes", [])) & set(c.get("excludedResourceTypes", [])): err(f"{path.name}:{rid} type overlap")
        for k in ("requestDomains", "excludedRequestDomains", "initiatorDomains", "excludedInitiatorDomains"):
            v = c.get(k)
            if v is not None:
                if not isinstance(v, list) or not v: err(f"{path.name}:{rid} empty/invalid {k}")
                else:
                    for d in v:
                        if not DOMAIN_RE.match(d) or d != d.lower(): err(f"{path.name}:{rid} bad domain {d!r}")
                    if len(set(v)) != len(v): err(f"{path.name}:{rid} duplicate domains in {k}")
        if c.get("domainType") not in (None, "firstParty", "thirdParty"): err(f"{path.name}:{rid} bad domainType")
    return len(rules)


def main():
    for target in ("chromium", "firefox"):
        d = PKG / target
        m = json.loads((d / "manifest.json").read_text())
        notes.append(f"{target}: manifest v{m['manifest_version']} '{m['name']}' {m['version']}")
        if m["manifest_version"] != 3: err(f"{target}: not MV3")
        if len(m["description"]) > 132: err(f"{target}: description > 132 chars")
        if "Zix - T2 Development" not in m["description"]: err(f"{target}: description missing attribution")
        if m.get("author") != "Zix | T2 Development": err(f"{target}: author")
        if re.search(r"claude|gpt|openai|anthropic|chatgpt|copilot|gemini|grok", json.dumps(m), re.I): err("AI credit in manifest")
        # referenced files
        refs = []
        refs += list(m["icons"].values()) + list(m["action"]["default_icon"].values())
        refs += [m["action"]["default_popup"], m["options_ui"]["page"]]
        for cs in m["content_scripts"]:
            refs += cs.get("js", []) + cs.get("css", [])
            if cs.get("world") not in (None, "ISOLATED", "MAIN"): err(f"{target}: bad content script world {cs.get('world')}")
            if cs.get("world") == "MAIN":
                # page-world scripts are limited to Twitch and must not carry extension CSS or helpers
                if any(not re.match(r"^https://\*\.twitch\.tv/\*$", mt) for mt in cs["matches"]): err(f"{target}: MAIN-world script outside twitch.tv")
                if cs.get("css") or cs["js"] != ["content/twitch-main.js"]: err(f"{target}: unexpected MAIN-world files {cs['js']}")
        if target == "firefox":
            mv = int(m["browser_specific_settings"]["gecko"]["strict_min_version"].split(".")[0])
            if any(cs.get("world") == "MAIN" for cs in m["content_scripts"]) and mv < 128:
                err("firefox: MAIN-world content scripts need strict_min_version >= 128")
        for rr in m["declarative_net_request"]["rule_resources"]: refs.append(rr["path"])
        bg = m["background"]
        refs += [bg["service_worker"]] if "service_worker" in bg else bg["scripts"]
        for f in refs:
            if not (d / f).is_file(): err(f"{target}: missing referenced file {f}")
        # html references
        for html in d.rglob("*.html"):
            for ref in re.findall(r'(?:src|href)="([^"#?]+)"', html.read_text()):
                if re.match(r"^[a-z]+:", ref): err(f"{html.name}: external reference {ref}")
                elif not (html.parent / ref).resolve().is_file(): err(f"{html.name}: missing {ref}")
        # permissions minimal
        notes.append(f"{target}: permissions={m['permissions']}, host_permissions={m.get('host_permissions')}")
        if sorted(m["permissions"]) != ["activeTab", "declarativeNetRequest", "storage"] or m.get("host_permissions"):
            err(f"{target}: permissions changed")
        # rulesets
        ids, total = set(), 0
        for rr in m["declarative_net_request"]["rule_resources"]:
            n = check_ruleset(d / rr["path"], ids)
            notes.append(f"{target}: ruleset {rr['id']}: {n} rules")
            total += n
        notes.append(f"{target}: total static rules {total} (limit 30,000 guaranteed)")
        if total > 30000: err(f"{target}: over 30,000 static rules")
        # JS syntax + forbidden patterns
        for js in d.rglob("*.js"):
            r = subprocess.run(["node", "--check", str(js)], capture_output=True, text=True)
            if r.returncode: err(f"node --check {js}: {r.stderr.strip()}")
            src = re.sub(r"/\*.*?\*/", "", js.read_text(), flags=re.S)
            src = re.sub(r"(?m)(^|\s)//[^\n]*$", "", src)
            rel = js.relative_to(d).as_posix()
            if rel == TWITCH_MODULE:
                # The Twitch module runs in the page and re-uses Twitch's own fetch/XHR to Twitch hosts only.
                if re.search(r"\beval\s*\(|new Function\s*\(|innerHTML|document\.write|WebSocket|sendBeacon|importScripts\(\s*['\"`]https?:", src):
                    err(f"forbidden pattern in {rel}")
                for u in re.findall(r"https?://[^\s'\"`]+", src):
                    if not re.match(r"^https://(gql\.twitch\.tv|usher\.ttvnw\.net)/", u): err(f"{rel}: non-Twitch URL literal {u}")
                continue
            if re.search(r"\beval\s*\(|new Function\s*\(|\bfetch\s*\(|XMLHttpRequest|innerHTML|document\.write|WebSocket|sendBeacon", src):
                err(f"forbidden pattern in {rel}")
            if re.search(r"https?://[^\s'\"`]+", src):
                err(f"URL literal in code {rel}")
        # css: each rule line parses as simple one-selector rule
        for css in d.glob("content/*.css"):
            bad = [l for l in css.read_text().splitlines()
                   if l and not l.startswith(("/*", "   ")) and not re.match(r"^html:not\(\[data-t2-shield-off\]\) .+\{display:none!important\}$", l)]
            if bad: err(f"{css.name}: {len(bad)} malformed lines, e.g. {bad[0]}")
    # both packages share identical code
    for f in ["background/background.js", "lib/common.js", "popup/popup.js", "options/options.js", "content/guard.js",
              "content/twitch-main.js", "content/twitch-bridge.js",
              "rules/ads.json", "rules/trackers.json"]:
        if (PKG / "chromium" / f).read_bytes() != (PKG / "firefox" / f).read_bytes():
            err(f"packages differ in {f}")
    print("\n".join(notes))
    if errors:
        print("\nFAILURES:"); print("\n".join(errors[:50])); sys.exit(1)
    print("\nVALIDATION OK")


if __name__ == "__main__":
    main()
