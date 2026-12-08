# T2 Shield — ad & tracker blocker

**Creator/Developer:** Zix · **Company:** T2 Development
Manifest V3 extension for **Chrome, Edge, Brave, Opera, Vivaldi** (one Chromium package) and **Firefox 113+**
(separate package, same code). Safari: see below.

* No analytics, no accounts, no remote code, **no network requests of its own** (verified by static scan: no
  `fetch`/`XMLHttpRequest`/`WebSocket`/`eval`/remote URLs in the code).
* Permissions: `declarativeNetRequest`, `storage`, `activeTab`. No host permissions (the cosmetic content script
  matches `http(s)://*/*`, which browsers describe as "read data on all websites"; it only sets one attribute on `<html>`).

## Features
* **Network blocking** with declarativeNetRequest static rulesets (`ads`, `trackers`) — 13,218 rules covering
  ~100,000 ad/tracker domain entries (many domains are merged into one rule using `requestDomains`).
* **Cosmetic filtering** — ~13,670 generic element-hiding selectors (EasyList generic + a small T2 core set) injected as a
  browser-managed stylesheet at `document_start` (no JS runs per element, no MutationObserver, CSP-proof).
* **Popup** (dark T2 theme): global on/off, per-site on/off, blocked count for the current tab.
* **Options page**: master switch, toggle Ads / Trackers rulesets, allowlist manager (add / remove / remove all).
* **Per-site allowlist** via one dynamic `allowAllRequests` rule + the cosmetic stylesheet switched off for that site.
  Allowlisting `example.com` also covers its subdomains. Entries are validated (no wildcards, IPs, ports, credentials,
  non-http(s) schemes, public suffixes; URLs are reduced to the hostname; max 500 sites).

## Install (developer / sideload)
**Chrome / Edge / Brave / Opera / Vivaldi** — use `t2-shield-chromium-1.0.0.zip` (or the unpacked `packages/chromium/`)
1. Unzip the zip to a permanent folder (the browser reads from it; don't delete it).
2. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`, Opera: `opera://extensions`, Vivaldi: `vivaldi://extensions`).
3. Turn on **Developer mode** → **Load unpacked** → pick the unzipped folder (the one containing `manifest.json`).
4. Pin the shield icon from the puzzle-piece menu.
Chrome ≥ 120 required. Store submission: upload the zip to the Chrome Web Store Developer Dashboard (Edge Add-ons and
Opera Add-ons accept the same package; Brave/Vivaldi use the Chrome Web Store).

**Firefox** — use `t2-shield-firefox-1.0.0.zip` (Firefox ≥ 113)
1. Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select the zip (or `manifest.json` in `packages/firefox/`).
   Temporary add-ons disappear when Firefox closes.
2. If Firefox does not grant site access automatically (it is optional for MV3 add-ons), open `about:addons` → T2 Shield →
   **Permissions** → allow *Access your data for all websites*; without it only the cosmetic hiding is inactive
   (network blocking works without it).
3. Permanent install: submit the zip at https://addons.mozilla.org/developers/ (the add-on id is `t2-shield@t2development`).
   *Review note:* AMO's linter prints one `COINMINER_USAGE_DETECTED` warning for `rules/trackers.json` — a false positive:
   the file *blocks* crypto-miner domains (e.g. coinhive), it does not run any miner.

**Safari (macOS/iOS)** — not built here (needs a Mac + Xcode + Apple developer account). On a Mac run:
```
xcrun safari-web-extension-converter /path/to/packages/chromium --app-name "T2 Shield" --bundle-identifier com.t2development.t2shield
```
then build/run the generated Xcode project and enable it in Safari → Settings → Extensions. Safari supports a lower
declarativeNetRequest rule limit, so the rulesets may need trimming there. Untested.

## Build from source
```
npm install                       # dev tools only (web-ext, puppeteer-core, selenium-webdriver)
python3 tools/fetch_lists.py      # download EasyList / EasyPrivacy / Peter Lowe's list into ./lists
python3 tools/convert_lists.py    # regenerate src/rules/*.json + src/content/cosmetic-*.css (+ tools/build-report.json)
python3 tools/build.py            # packages/chromium, packages/firefox + zips (+ source zip)
python3 tools/validate.py         # manifest / ruleset schema / file refs / node --check / forbidden-API scan
npx web-ext lint --source-dir packages/firefox
node tests/e2e.mjs                # real Chrome (CHROME_PATH=/usr/bin/google-chrome)
FIREFOX_BIN=... GECKODRIVER_PATH=... MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 node tests/firefox-e2e.mjs
```
Layout: `src/` shared extension code · `manifests/` common + per-browser manifest fragments · `tools/` list converter, icons,
build, validate · `tests/` end-to-end tests · `packages/` build output (zips) · `lists/` downloaded upstream lists.

## How it works
`chrome.storage.local["t2settings"]` is the single source of truth; the background worker's `reconcile()` enables/disables
the static rulesets and keeps one dynamic allowlist rule in sync. The popup/options pages send validated patches to the
background (messages from web pages/other extensions are rejected). The content script only sets/removes
`data-t2-shield-off` on `<html>`; every cosmetic selector is prefixed with `html:not([data-t2-shield-off])`.

## Limitations (please read)
* **YouTube / Twitch / streaming in-video ads are not reliably blocked.** Those ads are served from the same
  domains as the video itself and are stitched into the stream; MV3 network rules can't rewrite page scripts or responses.
  uBlock Origin on Firefox (MV2) is still stronger for this.
* MV3 caps rules: this build uses 13,218 of the 30,000 guaranteed static rules. Not supported (dropped by the converter):
  regex filters, `$popup`, `$redirect`, `$removeparam`, `$csp`, scriptlets, site-specific/extended cosmetic filters
  (`example.com##...`, `:has()`, `:-abp-*`). So it blocks less than a full uBlock Origin / AdGuard setup. Popups are not blocked.
* Lists are a **snapshot** (2026-12-08); the extension never updates them itself. Regenerate and ship a new version to update.
* Blocked counter: Chromium reads `getMatchedRules` (works for the tab you opened the popup on, via `activeTab`) and also shows
  Chrome's native toolbar badge count. **Firefox 161 doesn't expose `getMatchedRules`/`setExtensionActionOptions` without a debug pref, so the count shows "–" there.**
* Count excludes rules matched >5 min ago for closed documents (Chrome API behaviour) and counts allow-exception matches in the static rulesets.
* Some sites may break (e.g. consent/checkout flows relying on blocked trackers): use the popup "This site" switch.
* Like any adblock rule list, domains blocked by EasyPrivacy include some analytics endpoints some sites need; ads may still
  appear as empty space where a site hides them with JS.
* Safari: unbuilt/untested. Mobile Chrome: no extension support. Firefox for Android not tested.

## Licensing / attribution
Rule data is derived from **EasyList and EasyPrivacy** (The EasyList authors, CC BY-SA 3.0 / GPLv3) and **Peter Lowe's ad server
list**. Not original work of Zix/T2 Development. See `THIRD_PARTY_NOTICES.md` (shipped inside both packages). Project code:
see `LICENSE` (all rights reserved by default — change it if you want to open-source).
