#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (C) 2026 Zix | T2 Development
"""Convert ABP-syntax filter lists into declarativeNetRequest static rulesets
and a generic cosmetic (element hiding) stylesheet.

Inputs  (./lists):  easylist.txt, easyprivacy.txt, peterlowe.txt
Outputs (./src):    rules/ads.json, rules/trackers.json,
                    content/cosmetic-easylist.css, content/cosmetic-core.css,
                    ../THIRD_PARTY_NOTICES.md (list versions), ../tools/build-report.json

Strategy
  * Plain domain filters (||host^ [$options]) are merged into a few rules that
    use `requestDomains` -> thousands of domains cost only a handful of rules.
  * Other URL-pattern filters become one rule each (urlFilter), until the
    per-ruleset budget is used.
  * Exception filters (@@) that map cleanly become `allow` rules.
  * Anything that DNR cannot express (regex, redirect=, csp=, removeparam=,
    popup/document-level options, scriptlets, ...) is skipped and counted.

Developed by Zix - T2 Development
"""
import json, pathlib, re, sys, collections

ROOT = pathlib.Path(__file__).resolve().parent.parent
LISTS = ROOT / "lists"
SRC = ROOT / "src"

# Chrome and Firefox both guarantee 30,000 static rules per extension (all
# enabled rulesets combined). Stay clearly below that.
TOTAL_BUDGET = 29000
BUDGET = {"ads": 17500, "trackers": 11000}   # sum = 28,500 < 29,000 < 30,000

TYPE_MAP = {
    "script": "script", "image": "image", "stylesheet": "stylesheet", "css": "stylesheet",
    "object": "object", "xmlhttprequest": "xmlhttprequest", "xhr": "xmlhttprequest",
    "subdocument": "sub_frame", "frame": "sub_frame", "ping": "ping", "beacon": "ping",
    "media": "media", "font": "font", "websocket": "websocket", "other": "other",
}
HOST_RE = re.compile(r"^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")
IP_RE = re.compile(r"^\d+\.\d+\.\d+\.\d+$")
DOMAIN_OPT_RE = re.compile(r"^~?(?:[a-z0-9-]+\.)+[a-z0-9-]+$")


def read_list(name):
    return (LISTS / name).read_text(encoding="utf-8", errors="replace").splitlines()


def header_meta(lines):
    meta = {}
    for l in lines[:20]:
        m = re.match(r"^! (Version|Title|Last modified): (.+)$", l)
        if m:
            meta[m.group(1)] = m.group(2).strip()
    return meta


class Stats(collections.Counter):
    pass


def parse_options(opt_str, stats):
    """Return dict of DNR condition fragments or None if unsupported."""
    cond = {}
    types, ex_types = [], []
    init, ex_init = [], []
    priority = None
    for raw in opt_str.split(","):
        o = raw.strip()
        if not o:
            continue
        neg = o.startswith("~")
        name = o[1:] if neg else o
        if name in ("third-party", "3p"):
            cond["domainType"] = "firstParty" if neg else "thirdParty"
        elif name in ("first-party", "1p"):
            cond["domainType"] = "thirdParty" if neg else "firstParty"
        elif name in TYPE_MAP:
            (ex_types if neg else types).append(TYPE_MAP[name])
        elif name == "match-case":
            cond["isUrlFilterCaseSensitive"] = True
        elif name == "important":
            priority = 3
        elif o.startswith("domain="):
            for d in o[7:].split("|"):
                d = d.strip().lower()
                n = d.startswith("~")
                dd = d[1:] if n else d
                if not DOMAIN_OPT_RE.match(dd):
                    stats["skip_bad_domain_opt"] += 1
                    return None
                (ex_init if n else init).append(dd)
        else:
            stats["skip_option:" + name.split("=")[0]] += 1
            return None
    if types:
        cond["resourceTypes"] = sorted(set(types))
    if ex_types:
        cond["excludedResourceTypes"] = sorted(set(ex_types))
    if init:
        cond["initiatorDomains"] = sorted(set(init))
    if ex_init:
        cond["excludedInitiatorDomains"] = sorted(set(ex_init))
    return cond, priority


def split_filter(line):
    """Split 'pattern$options' (options separator is the last '$' that is followed by option chars)."""
    idx = line.rfind("$")
    if idx == -1:
        return line, ""
    tail = line[idx + 1:]
    if re.match(r"^[~a-z0-9_,=|.\-*]+$", tail, re.I) and not tail.startswith("/"):
        return line[:idx], tail
    return line, ""


def convert_network(lines, stats):
    """Yield (kind, payload) tuples: ('domain', key, host) or ('rule', rule_dict)."""
    for line in lines:
        line = line.strip()
        if not line or line[0] in "![" or "#" in line and re.search(r"#[@?$%]*#", line):
            if line and line[0] not in "![":
                stats["cosmetic_lines"] += 1
            continue
        action = "block"
        if line.startswith("@@"):
            action = "allow"
            line = line[2:]
        pattern, opts = split_filter(line)
        if not pattern or not pattern.isascii():
            stats["skip_nonascii_or_empty"] += 1
            continue
        if pattern.startswith("/") and pattern.endswith("/") and len(pattern) > 2:
            stats["skip_regex"] += 1
            continue
        parsed = parse_options(opts, stats) if opts else ({}, None)
        if parsed is None:
            continue
        cond, prio = parsed
        if action == "allow":
            priority = 2
        else:
            priority = prio or 1
        # DNR cannot express these for allow rules safely
        if len(pattern) < 4 or pattern.startswith("||*") or pattern in ("|", "||"):
            stats["skip_pattern_shape"] += 1
            continue
        # plain domain filter?
        m = re.match(r"^\|\|([a-z0-9.-]+)\^?$", pattern)
        if m and HOST_RE.match(m.group(1)) and not IP_RE.match(m.group(1)) and not cond.get("isUrlFilterCaseSensitive"):
            yield ("domain", action, priority, cond, m.group(1))
            continue
        c = dict(cond)
        c["urlFilter"] = pattern
        c.setdefault("isUrlFilterCaseSensitive", False)
        yield ("rule", action, priority, c)


def build_ruleset(line_sets, budget, id_start, stats, extra_domains=()):
    groups = collections.OrderedDict()
    singles = []
    seen_single = set()
    for lines in line_sets:
        for item in convert_network(lines, stats):
            if item[0] == "domain":
                _, action, prio, cond, host = item
                key = (action, prio, json.dumps(cond, sort_keys=True))
                groups.setdefault(key, set()).add(host)
            else:
                _, action, prio, c = item
                key = (action, prio, json.dumps(c, sort_keys=True))
                if key in seen_single:
                    stats["dup_rule"] += 1
                    continue
                seen_single.add(key)
                singles.append((action, prio, c))
    for host in extra_domains:
        groups.setdefault(("block", 1, "{}"), set()).add(host)

    rules = []
    rid = id_start
    # 1) grouped domain rules
    for (action, prio, cond_json), hosts in groups.items():
        cond = json.loads(cond_json)
        cond["requestDomains"] = sorted(hosts)
        rules.append({"id": rid, "priority": prio, "action": {"type": action}, "condition": cond})
        rid += 1
    stats["grouped_rules"] = len(rules)
    stats["grouped_domains"] = sum(len(h) for h in groups.values())
    # 2) exceptions first (they protect against breakage), then blocks
    singles.sort(key=lambda t: 0 if t[0] == "allow" else 1)
    dropped = 0
    for action, prio, c in singles:
        if len(rules) >= budget:
            dropped += 1
            continue
        rules.append({"id": rid, "priority": prio, "action": {"type": action}, "condition": c})
        rid += 1
    stats["single_rules_total_candidates"] = len(singles)
    stats["single_rules_dropped_over_budget"] = dropped
    return rules


# ---------------------------------------------------------------- cosmetic
SEL_QUOTED = re.compile(r'"[^"\\{}]*"|\'[^\'\\{}]*\'')
SEL_OK = re.compile(r"^[A-Za-z0-9_\-.#\[\]=*^$~|>+\" ]+$")


def simple_generic_selector(sel):
    sel = sel.strip()
    if not sel or len(sel) > 200 or ":" in re.sub(SEL_QUOTED, "", sel) or "," in re.sub(SEL_QUOTED, "", sel):
        return None
    stripped = re.sub(SEL_QUOTED, '""', sel)
    if not SEL_OK.match(stripped):
        return None
    # balanced brackets
    if stripped.count("[") != stripped.count("]"):
        return None
    if re.search(r"[>+]\s*$|^\s*[>+]", stripped):
        return None
    return sel


def convert_cosmetic(lines):
    out, seen = [], set()
    skipped = 0
    for line in lines:
        if not line.startswith("##"):
            continue
        sel = simple_generic_selector(line[2:])
        if sel is None:
            skipped += 1
            continue
        if sel in seen:
            continue
        seen.add(sel)
        out.append(sel)
    return out, skipped


# Selectors are prefixed so the content script can switch hiding off for
# allowlisted sites / global pause by setting an attribute on <html>.
PREFIX = "html:not([data-t2-shield-off]) "


def css_from_selectors(sels):
    return "\n".join(f"{PREFIX}{s}{{display:none!important}}" for s in sels) + "\n"


def main():
    el = read_list("easylist.txt")
    ep = read_list("easyprivacy.txt")
    pl = [l.strip().lower() for l in read_list("peterlowe.txt") if l.strip() and not l.startswith("#")]
    pl = [h for h in pl if HOST_RE.match(h) and not IP_RE.match(h)]

    report = {"sources": {"easylist": header_meta(el), "easyprivacy": header_meta(ep),
                          "peterlowe_hosts": len(pl)}}

    st_ads, st_trk = Stats(), Stats()
    ads = build_ruleset([el], BUDGET["ads"], 1, st_ads, extra_domains=pl)
    trackers = build_ruleset([ep], BUDGET["trackers"], 100001, st_trk)

    # Safety: never include a rule that could block top-level navigation.
    for rs in (ads, trackers):
        for r in rs:
            assert "main_frame" not in r["condition"].get("resourceTypes", []), r
    ids = [r["id"] for r in ads + trackers]
    assert len(ids) == len(set(ids)), "duplicate ids"
    assert len(ads) + len(trackers) <= TOTAL_BUDGET, "over total static-rule budget"

    (SRC / "rules").mkdir(parents=True, exist_ok=True)
    for name, rs in (("ads", ads), ("trackers", trackers)):
        (SRC / "rules" / f"{name}.json").write_text(json.dumps(rs, separators=(",", ":")), encoding="utf-8")

    # cosmetic
    sels, skipped = convert_cosmetic(el)
    (SRC / "content" / "cosmetic-easylist.css").write_text(
        "/* Derived from EasyList (https://easylist.to/) generic element-hiding filters.\n"
        "   Licensed CC BY-SA 3.0 / GPLv3 - see THIRD_PARTY_NOTICES.md. Generated by tools/convert_lists.py */\n"
        + css_from_selectors(sels), encoding="utf-8")
    core = [l.strip() for l in (ROOT / "tools/data/core-selectors.txt").read_text().splitlines()
            if l.strip() and not l.startswith("#")]
    core_ok = [s for s in core if simple_generic_selector(s)]
    assert len(core_ok) == len(core), "invalid core selector: " + str(set(core) - set(core_ok))
    (SRC / "content" / "cosmetic-core.css").write_text(
        "/* SPDX-License-Identifier: MIT */\n"
        "/* Copyright (C) 2026 Zix | T2 Development */\n"
        "/* T2 Shield core generic ad-container selectors. Developed by Zix - T2 Development */\n"
        + css_from_selectors(core), encoding="utf-8")

    report["rulesets"] = {
        "ads": {"rules": len(ads), "stats": dict(st_ads)},
        "trackers": {"rules": len(trackers), "stats": dict(st_trk)},
        "total_static_rules": len(ads) + len(trackers),
    }
    report["cosmetic"] = {"easylist_generic_selectors": len(sels), "easylist_skipped": skipped, "core_selectors": len(core)}
    (ROOT / "tools" / "build-report.json").write_text(json.dumps(report, indent=2, sort_keys=True), encoding="utf-8")
    print(json.dumps(report, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
