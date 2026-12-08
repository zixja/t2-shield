# Changelog

All notable changes to T2 Shield are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-08

### Added

- **Twitch stream ad blocking.** Twitch stitches ads into the video stream on its servers, so network rules cannot
  remove them. A new Twitch module (`src/content/twitch-main.js`, page "MAIN" world, twitch.tv only) checks the stream's
  playlists inside Twitch's video worker. During an ad break it plays an ad-free copy of the same stream from another
  Twitch player type, or removes the ad segments so the player waits instead of showing the ad. A small on-page notice
  says when an ad was blocked.
- **Block Twitch ads** switch (on by default) on the settings page, and in the popup when you are on twitch.tv.
- `src/content/twitch-bridge.js`: passes the switch state to the Twitch module.
- Tests: `tests/twitch-unit.mjs` (58 checks on sample and real, redacted Twitch playlists), `tests/twitch-e2e.mjs`
  (headless Chrome) and `tests/twitch-firefox-e2e.mjs` (Firefox) against a local Twitch stand-in (`tests/twitch-mock.mjs`).

### Changed

- Firefox minimum version is now 128 (needed for `world: "MAIN"` content scripts).
- `tools/validate.py` allows `fetch`/XHR only in the Twitch module and only to Twitch URLs, checks that MAIN-world
  scripts are limited to twitch.tv, and fails if the permissions change.
- The source zip never includes signing keys (`store/keys/`, `*.pem`, `*.crx`).
- Project `LICENSE` is now the MIT License (filter data keeps its GPLv3 / CC BY-SA 3.0 license).

### Notes

- No new permissions. The only network requests T2 Shield makes itself go to Twitch, on twitch.tv.
- Twitch ad blocking is best effort: Twitch changes often, and a short purple/loading screen or a few seconds at
  lower quality can still happen during an ad break.

## [1.0.0] - 2026-12-08

### Added

- First release of T2 Shield, a Manifest V3 ad and tracker blocker by Zix | T2 Development.
- Network blocking with two declarativeNetRequest static rulesets (`ads`, `trackers`): 13,218 rules covering
  about 100,000 ad/tracker domain entries, derived from EasyList, EasyPrivacy and Peter Lowe's Ad and tracking server list
  (snapshot 2026-12-08).
- Cosmetic filtering with about 13,670 generic element-hiding selectors (EasyList generic filters plus a T2 core set).
- Toolbar popup in the dark T2 theme: global on/off switch, per-site on/off switch, blocked-request count for the current tab
  (Chromium browsers; shows "–" in Firefox).
- Settings page: master switch, Ads and Trackers ruleset switches, allowlist manager (add, remove, remove all) with input validation.
- Per-site allowlist that also covers subdomains.
- One Chromium package (Chrome, Edge, Brave, Opera, Vivaldi) and one Firefox package (Firefox 113+).
- Build, list-conversion and validation tools in `tools/`, and end-to-end tests in `tests/`.

### Licensing

- Original T2 Shield code is released under the MIT License.
- Generated filter data (`src/rules/ads.json`, `src/rules/trackers.json`, `src/content/cosmetic-easylist.css`) remains under
  the upstream EasyList / EasyPrivacy dual license (GPLv3-or-later or CC BY-SA 3.0-or-later). See `THIRD_PARTY_NOTICES.md`.

[1.1.0]: https://github.com/zixja/t2-shield/releases/tag/v1.1.0
[1.0.0]: https://github.com/zixja/t2-shield/releases/tag/v1.0.0
