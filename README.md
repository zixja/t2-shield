<p align="center">
  <img src="docs/images/banner.png" alt="T2 Shield — fast, private ad and tracker blocker" width="100%">
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-9BE32A">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-101010">
  <img alt="Version 1.1.0" src="https://img.shields.io/badge/version-1.1.0-blue">
  <img alt="Browsers: Chrome, Edge, Brave, Opera, Vivaldi, Firefox" src="https://img.shields.io/badge/browsers-Chrome%20%7C%20Edge%20%7C%20Brave%20%7C%20Opera%20%7C%20Vivaldi%20%7C%20Firefox-lightgrey">
</p>

**T2 Shield** is a lightweight, private ad and tracker blocker built on the Manifest V3 extension platform.
It blocks requests to known ad and tracking servers and hides common ad containers on web pages.

- **Creator / Developer:** Zix
- **Development Company:** T2 Development

One Chromium package works in **Chrome, Edge, Brave, Opera and Vivaldi**. A separate Firefox package (Firefox 128+)
uses the same code.

## Screenshots

<p align="center">
  <img src="docs/images/screenshot-before-after.png" alt="A local demo news page before and after enabling T2 Shield: the banner ad and the sponsored box are gone" width="100%">
</p>

<p align="center">
  <img src="docs/images/screenshot-popup.png" alt="T2 Shield popup showing 3 blocked on this page, the Protection switch and the This site switch" width="320">
  &nbsp;&nbsp;
  <img src="docs/images/screenshot-options.png" alt="T2 Shield settings page with protection toggles and the allowlisted sites manager" width="560">
</p>

<p align="center"><sub>Real captures from T2 Shield 1.0.0 running in headless Chrome on a local demo page (no real website shown).
The popup screenshot uses the test setup from <code>tests/e2e.mjs</code>, which stands in for the toolbar click that gives the popup access to the current tab.</sub></p>

## Features

- **Network blocking** with declarativeNetRequest static rulesets (`ads`, `trackers`): 13,218 rules covering
  about 100,000 ad/tracker domain entries (many domains are merged into one rule with `requestDomains`).
- **Cosmetic filtering**: about 13,670 generic element-hiding selectors (EasyList generic filters plus a small T2 core set),
  applied as a browser-managed stylesheet at `document_start`. No JavaScript runs per element and no MutationObserver is used.
- **Twitch stream ads** (new in 1.1.0): Twitch stitches its ads into the live video stream, so network rules cannot see
  them. T2 Shield checks the stream's playlists inside Twitch's video worker. When an ad break starts it plays an ad-free
  copy of the same stream from Twitch (another Twitch player type, sometimes at lower quality), or removes the ad segments
  so the player waits instead of showing the ad. A small notice says when an ad was blocked. Switch: **Block Twitch ads**
  (on by default) on the settings page, and in the popup on twitch.tv. See [How the Twitch module works](#how-the-twitch-module-works).
- **Popup** in the dark T2 theme: global on/off switch, per-site on/off switch, the number of requests blocked on the
  current tab, and a Twitch ads switch on twitch.tv.
- **Settings page**: master switch, separate switches for the Ads and Trackers rulesets, **Block Twitch ads**, and an
  allowlist manager (add, remove, remove all).
- **Per-site allowlist**: allowlisting `example.com` also covers its subdomains. Entries are validated
  (no wildcards, IP addresses, ports, credentials, non-http(s) schemes or public suffixes; URLs are reduced to the hostname;
  up to 500 sites).
- **Private by design**: no analytics, no accounts, no remote code. The only requests T2 Shield makes itself go to Twitch, on twitch.tv.
  See [Privacy](#privacy).

## Privacy

T2 Shield does not collect, store or transmit any personal data.

- The filter rules are bundled inside the extension and are never downloaded or updated automatically.
- The **only network requests T2 Shield makes itself** are on twitch.tv, to Twitch's own servers, to get an ad-free copy of the stream you are watching during an ad break. Your Twitch login token is never read or sent, and nothing goes to T2 Development or anyone else.
- Your settings (on/off state, ruleset switches, allowlist) are saved only in the browser's local extension storage (`storage.local`).
- It contains no analytics, telemetry, tracking or remote code.

Details: [PRIVACY.md](PRIVACY.md).

### Permissions

| Permission | Why it is needed |
| --- | --- |
| `declarativeNetRequest` | Lets the browser block ad and tracker requests using the bundled rules. |
| `storage` | Saves your settings and allowlist locally. |
| `activeTab` | Lets the popup read the current tab's address and blocked-request count when you click the toolbar icon. |

There are no host permissions. The cosmetic content script matches `http://*/*` and `https://*/*`, which browsers describe
as "read and change your data on all websites". It only sets or removes one attribute on the page's `<html>` element.

## Install

Ready-made packages are attached to the **Releases** page of this repository:
`t2-shield-chromium-1.1.0.zip` and `t2-shield-firefox-1.1.0.zip`. You can also [build them from source](#build-from-source).

### Chrome / Edge / Brave / Opera / Vivaldi

1. Download `t2-shield-chromium-1.1.0.zip` and unzip it to a folder you will keep (the browser loads the extension from that folder).
2. Open the extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
   - Opera: `opera://extensions`
   - Vivaldi: `vivaldi://extensions`
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the unzipped folder (the one that contains `manifest.json`).
5. Pin T2 Shield from the extensions menu in the toolbar.

Requires Chrome 120 or newer (or a Chromium-based browser of the same age).
Opera has its own built-in ad blocker; you can leave it on or turn it off.

### Firefox

1. Download `t2-shield-firefox-1.1.0.zip`.
2. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on…**.
3. Select the zip file (or `manifest.json` inside the unzipped Firefox package).
   Temporary add-ons are removed when Firefox closes.
4. If Firefox does not grant site access automatically (it is optional for Manifest V3 add-ons), open `about:addons` →
   **T2 Shield** → **Permissions** and allow *Access your data for all websites*. Without it only the cosmetic hiding is
   inactive; network blocking still works.

Requires Firefox 128 or newer (the Twitch module uses a `world: "MAIN"` content script, available since Firefox 128). For a permanent install, the Firefox package has to be signed by Mozilla, which means
submitting it at [addons.mozilla.org/developers](https://addons.mozilla.org/developers/). The add-on id is `t2-shield@t2development`.

> **Review note:** Mozilla's add-on linter reports one `COINMINER_USAGE_DETECTED` warning for `rules/trackers.json`.
> This is a false positive: the file *blocks* crypto-miner domains (for example coinhive); it does not run a miner.

### Safari

Not built or tested. Safari needs a wrapper app built on a Mac with Xcode. On a Mac, after building the Chromium package:

```
xcrun safari-web-extension-converter packages/chromium --app-name "T2 Shield" --bundle-identifier com.t2development.t2shield
```

Safari supports fewer declarativeNetRequest rules, so the rulesets may need trimming there.

## Build from source

Requirements: Python 3.8+ (standard library only) and Node.js 18+ (for `node --check` and the tests).
The end-to-end tests also need `npm install` and a Chrome or Firefox binary.

```
git clone https://github.com/zixja/t2-shield.git
cd t2-shield

python3 tools/build.py        # builds packages/chromium, packages/firefox and the zips
python3 tools/validate.py     # manifest / ruleset / file-reference checks, node --check, forbidden-API scan
```

`tools/build.py` produces:

| Output | Contents |
| --- | --- |
| `packages/chromium/` | Unpacked extension for Chrome, Edge, Brave, Opera, Vivaldi (load unpacked) |
| `packages/firefox/` | Unpacked extension for Firefox |
| `packages/t2-shield-chromium-1.1.0.zip` | Chromium package for stores / releases |
| `packages/t2-shield-firefox-1.1.0.zip` | Firefox package for stores / releases |
| `packages/t2-shield-source-1.1.0.zip` | Source archive (without downloaded lists) |

The generated rules (`src/rules/*.json`) and cosmetic stylesheets (`src/content/cosmetic-*.css`) are committed,
so a fresh clone builds working packages without downloading any filter lists.

### Tests

```
npm install                                                                              # dev tools: puppeteer-core, selenium-webdriver, web-ext
node tests/e2e.mjs                                                                       # end-to-end tests in real Chrome (CHROME_PATH=/usr/bin/google-chrome)
FIREFOX_BIN=/path/to/firefox GECKODRIVER_PATH=/path/to/geckodriver MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 node tests/firefox-e2e.mjs
npx web-ext lint --source-dir packages/firefox                                           # Mozilla add-on linter
node tests/perf.mjs                                                                      # indicative cosmetic-CSS page-load cost
node tests/twitch-unit.mjs                                                               # Twitch module: playlist parsing, ad detection, worker hook (no browser)
node tests/twitch-e2e.mjs                                                                # Twitch module in real Chrome against a local Twitch stand-in
FIREFOX_BIN=/path/to/firefox MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 node tests/twitch-firefox-e2e.mjs   # same in Firefox
```

## Updating the filter lists

The bundled rules are a snapshot from **2026-12-08**. To refresh them:

```
python3 tools/fetch_lists.py     # downloads EasyList, EasyPrivacy and Peter Lowe's list into ./lists
python3 tools/convert_lists.py   # regenerates src/rules/*.json and src/content/cosmetic-*.css (+ tools/build-report.json)
python3 tools/build.py
python3 tools/validate.py
```

Then update the snapshot versions in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) (printed in `tools/build-report.json`),
add an entry to [CHANGELOG.md](CHANGELOG.md), bump the version in `manifests/common.json` and `package.json`, and publish a new release.

## How it works

- `chrome.storage.local["t2settings"]` is the single source of truth. The background worker's `reconcile()` enables or
  disables the static rulesets and keeps one dynamic allowlist rule in sync.
- The popup and settings pages send validated patches to the background worker. Messages from web pages or other
  extensions are rejected.
- The content script only sets or removes `data-t2-shield-off` on `<html>`. Every cosmetic selector is prefixed with
  `html:not([data-t2-shield-off])`, so allowlisted sites show their normal content.

## Project structure

```
t2-shield/
├── src/                        Shared extension code (both browsers)
│   ├── background/background.js   Settings, ruleset and allowlist management
│   ├── content/guard.js           Content script: toggles cosmetic hiding per site
│   ├── content/cosmetic-core.css  T2 core ad-container selectors (original)
│   ├── content/cosmetic-easylist.css  Generic hiding selectors derived from EasyList
│   ├── lib/common.js              Shared helpers (settings schema, hostname validation)
│   ├── popup/                     Toolbar popup (HTML/CSS/JS)
│   ├── options/                   Settings page (HTML/CSS/JS)
│   ├── rules/ads.json             Network rules derived from EasyList + Peter Lowe's list
│   ├── rules/trackers.json        Network rules derived from EasyPrivacy
│   ├── ui/theme.css               Shared dark T2 theme
│   └── icons/                     Extension icons
├── manifests/                  common.json + chromium.json / firefox.json manifest fragments
├── tools/                      List downloader/converter, icon generator, build, validate
│   └── data/core-selectors.txt    Source list for cosmetic-core.css
├── tests/                      End-to-end tests (Chrome, Firefox), Twitch module tests + sample playlists, performance check
├── .github/                    Issue/PR templates, CI workflow, README images
├── LICENSES/GPL-3.0.txt        GPL-3.0 text (upstream license of the EasyList-derived data)
├── LICENSE                     MIT License + scope note for the filter data
├── THIRD_PARTY_NOTICES.md      Filter list attribution and licenses
└── *.md                        Changelog, contributing, security, privacy, code of conduct
```

## How the Twitch module works

`src/content/twitch-main.js` runs in the twitch.tv page ("MAIN" world) at `document_start`, in twitch.tv frames only.

1. It wraps `window.Worker`. When Twitch starts its video worker, T2 Shield's own worker code, bundled in the same file
   and never downloaded, is loaded in front of Twitch's worker script. Other workers are left alone.
2. Inside the worker it wraps `fetch`. Master playlists from `usher.ttvnw.net` tell it which qualities the stream has.
   Media playlists from `*.ttvnw.net` are checked for stitched-ad markers: `Amazon|…` segment titles, `EXT-X-DATERANGE`
   tags with `CLASS="twitch-stitched-ad"` or `stitched-ad-…` ids, and `X-TV-TWITCH-AD-*` attributes.
3. During an ad it asks Twitch's GQL `PlaybackAccessToken` query for another player type (embed, site/android, autoplay,
   popout, picture-by-picture, site/ios; at most 3 tries per refresh, with cooldowns), using the page's own client id.
   If that copy is ad-free, the player gets it (same quality, or the closest lower one). If not, the ad segments are
   removed while keeping `MEDIA-SEQUENCE`, `DISCONTINUITY-SEQUENCE` and `EXT-X-MAP` correct, so the player waits instead
   of showing the ad. It switches back to the normal stream after two clean refreshes in a row.
4. Any error falls back to Twitch's original behaviour, so a failed hook never stops the player.

`src/content/twitch-bridge.js` (isolated world) publishes the switch as `data-t2-twitch="on|off"` on `<html>`. It is off
when protection is off, twitch.tv is allowlisted, or **Block Twitch ads** is off. 1.1.0 adds no new permissions: the
Twitch scripts match `https://*.twitch.tv/*`, which is already covered by the existing site access.

## Limitations

Please read before relying on T2 Shield:

- **Twitch ad blocking is best effort.** Twitch changes its player and ad system often, and every Twitch ad blocker breaks
  from time to time, so this module may need updates. During an ad break you may still see a short purple or loading
  screen, a few seconds at lower quality, or a small jump when the stream switches back. Twitch VODs and clips are not
  handled. Tested on 2026-12-08: the hook intercepted the real Twitch player's playlists in Chrome, and with a real Twitch
  ad playlist injected into a test copy the player showed the ad-free copy with no ad segment loaded. A natural ad break
  in the browser did not happen during testing, so that exact case is not verified.
- **YouTube and other in-video ads are not reliably blocked.** Those ads are served from the same domains as the
  video. Manifest V3 network rules cannot rewrite page scripts or responses.
- **Pop-up windows are not blocked.** Pop-up filters (`$popup`) cannot be expressed as declarativeNetRequest rules and were dropped.
- It blocks less than a full uBlock Origin or AdGuard setup. Also dropped by the converter: regex filters, `$redirect`,
  `$removeparam`, `$csp`, scriptlets, and site-specific or extended cosmetic filters (`example.com##...`, `:has()`, `:-abp-*`).
- The filter lists are a **static snapshot** (2026-12-08). The extension never updates them itself; updating means
  regenerating the rules and publishing a new version.
- **Blocked counter:** in Chromium browsers the popup reads `getMatchedRules` for the tab it was opened on, and Chrome shows
  its native toolbar badge count. Firefox does not expose `getMatchedRules` / `setExtensionActionOptions` to extensions,
  so the count shows **–** in Firefox.
- The count excludes rules matched more than 5 minutes ago for closed documents (Chrome API behaviour) and counts
  allow-exception matches in the static rulesets.
- Some sites may break (for example consent or checkout flows that rely on blocked trackers). Use the **This site** switch
  in the popup to allow a site.
- Mobile Chrome does not support extensions. Firefox for Android is not tested. Safari is not built or tested.

## Credits

- **T2 Shield** — created and developed by **Zix | T2 Development**.
- **EasyList** and **EasyPrivacy** — The EasyList authors (https://easylist.to/). Source of the network rules and the
  generic element-hiding selectors.
- **Peter Lowe's Ad and tracking server list** — Peter Lowe (https://pgl.yoyo.org/adservers/). Source of additional ad-server hostnames.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for snapshot versions and license details.

## License

- **T2 Shield's original code, user interface, icons, tools and tests** are licensed under the **MIT License**.
  See [LICENSE](LICENSE).
- **The generated filter data** `src/rules/ads.json`, `src/rules/trackers.json` and `src/content/cosmetic-easylist.css`
  is **not** MIT licensed. It is derived from EasyList / EasyPrivacy and remains under their upstream dual license,
  **GNU GPL v3 (or later) or CC BY-SA 3.0 (or later)**, with attribution to The EasyList authors.
  `src/rules/ads.json` also contains hostnames from Peter Lowe's list, which invites others to
  "combine this list with yours or lists from other sites and put it up on the web".

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for details.

## Contributing

Bug reports, filter issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). To report a security problem, see [SECURITY.md](SECURITY.md).
