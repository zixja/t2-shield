# Privacy Policy — T2 Shield

**Effective date:** 2026-12-08
**Applies to:** T2 Shield 1.1.0 (browser extension for Chrome, Edge, Brave, Opera, Vivaldi and Firefox)
**Developer:** Zix | T2 Development

## Summary

T2 Shield does **not** collect, store, sell or share any personal data. It has no analytics, no telemetry,
no accounts and no servers.

## Data the extension stores

T2 Shield stores only your own settings, and only on your device, in the browser's local extension storage
(`storage.local`):

- whether protection is on or off,
- whether the Ads and Trackers rulesets are enabled,
- the list of websites you chose to allow (your allowlist).

This data never leaves your browser. Uninstalling the extension removes it.

## Data the extension reads

- **Current tab address:** when you open the popup, T2 Shield reads the address of the current tab (using the
  `activeTab` permission) to show the site name and to let you turn protection on or off for that site.
- **Blocked-request count:** in Chromium browsers the popup reads the browser's own count of requests blocked in the
  current tab to display it. Firefox does not provide this information, so the count shows "–" there.

This information is used only to display the popup. It is not saved or sent anywhere.

## Network requests

The filter rules are bundled inside the extension package. The extension never downloads filter lists and contains
no remote code.

The **only network requests T2 Shield makes itself** are on twitch.tv, to Twitch's own servers (`gql.twitch.tv`,
`usher.ttvnw.net` and Twitch's video servers). When Twitch starts an ad break in a stream you are watching, T2 Shield
asks Twitch for an ad-free copy of that same stream. These requests contain only the channel name and the same client
headers Twitch's own page already sends to Twitch (its public web client id, device id and client version/session/
integrity values). Your Twitch login token is never read or sent. Nothing is sent to T2 Development or to any other
party. You can switch this off with **Block Twitch ads** in Settings.

Like any content blocker, T2 Shield tells the browser to block requests that web pages try to make to ad and
tracking servers. Those requests are stopped by the browser; T2 Shield does not receive their contents.

## Permissions

| Permission | Purpose |
| --- | --- |
| `declarativeNetRequest` | Block ad and tracker requests using the bundled rules. |
| `storage` | Save your settings and allowlist locally. |
| `activeTab` | Show the current site and its blocked count in the popup. |

The cosmetic content script runs on `http://` and `https://` pages. It only sets or removes one attribute on the
page's `<html>` element so that ad containers are hidden (or shown, on allowlisted sites). It does not read page
content.

## Third parties

T2 Shield does not share data with third parties. The bundled filter data is derived from public filter lists
(EasyList, EasyPrivacy and Peter Lowe's Ad and tracking server list); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Children

T2 Shield does not knowingly collect any data from anyone, including children.

## Changes to this policy

If this policy changes, the updated version will be published in this repository with a new effective date.

## Contact

Questions about this policy can be asked by opening an issue in this repository's GitHub issue tracker.
