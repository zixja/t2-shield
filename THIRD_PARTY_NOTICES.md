# Third-party notices

T2 Shield's own code (everything outside `src/rules/` and `src/content/cosmetic-easylist.css`) was written by
Zix | T2 Development and is licensed under the **MIT License** (see `LICENSE`).

The **filter data** shipped in the extension is derived from the public lists below. It is *not* original work of
Zix or T2 Development, and it is **not** covered by the MIT License. It stays under the licenses of the lists it
was derived from, as described below.

| File (source tree) | File (packaged extension) | Derived from | License of the file |
| --- | --- | --- | --- |
| `src/rules/ads.json` | `rules/ads.json` | EasyList + Peter Lowe's Ad and tracking server list | GPLv3-or-later / CC BY-SA 3.0-or-later (from EasyList) |
| `src/rules/trackers.json` | `rules/trackers.json` | EasyPrivacy | GPLv3-or-later / CC BY-SA 3.0-or-later |
| `src/content/cosmetic-easylist.css` | `content/cosmetic-easylist.css` | EasyList (generic element-hiding filters) | GPLv3-or-later / CC BY-SA 3.0-or-later |

## EasyList and EasyPrivacy

- Project: https://easylist.to/  (repository: https://github.com/easylist)
- Authors: "The EasyList authors (https://easylist.to/)"
- Snapshots used (downloaded 2026-12-08):
  - EasyList — Version 202612080833 (last modified 08 Dec 2026 08:33 UTC)
  - EasyPrivacy — Version 202612080827 (last modified 08 Dec 2026 08:27 UTC)
- Licence: dual licensed under the GNU General Public License version 3 of the License, or (at your option) any
  later version, **and** Creative Commons Attribution-ShareAlike 3.0 Unported, or (at your option) any later
  version. You may use and/or modify the files as permitted by either licence.
  See https://easylist.to/pages/licence.html
  - GPLv3: https://www.gnu.org/licenses/gpl-3.0.html (full text: `LICENSES/GPL-3.0.txt`)
  - CC BY-SA 3.0: https://creativecommons.org/licenses/by-sa/3.0/
- What was derived:
  - `src/rules/ads.json`      — network filters from EasyList converted to declarativeNetRequest rules.
  - `src/rules/trackers.json` — network filters from EasyPrivacy converted to declarativeNetRequest rules.
  - `src/content/cosmetic-easylist.css` — generic element-hiding selectors from EasyList converted to CSS.
- Changes made: filters were converted from Adblock Plus syntax to declarativeNetRequest JSON / CSS by
  `tools/convert_lists.py` on 2026-12-08; filters that cannot be expressed (regular expressions, redirects, popups,
  etc.) were dropped; many plain-domain filters were merged into grouped rules.
- Because of the ShareAlike terms, these derived files remain available under the same licence terms
  (GPLv3-or-later or CC BY-SA 3.0-or-later) as the lists they come from.

## Peter Lowe's Ad and tracking server list

- Project: https://pgl.yoyo.org/adservers/
- Author: Peter Lowe
- Snapshot used: plain hostname list downloaded 2026-12-08 (3,578 valid hostnames).
- Terms: the list page does not state a formal licence. It says:
  "Feel free to combine this list with yours or lists from other sites and put it up on the web, though!"
  Hostnames from it are merged into `src/rules/ads.json`.
- Note: this encouragement to share the list is not a formal licence grant. If you redistribute T2 Shield
  commercially, you may wish to confirm the terms with the author.

## Regenerating

```
python3 tools/fetch_lists.py     # re-download the lists into ./lists
python3 tools/convert_lists.py   # regenerate src/rules/*.json and src/content/cosmetic-*.css
```
After regenerating, update the snapshot versions in this file (they are printed in `tools/build-report.json`).

## Twitch module (1.1.0)

`content/twitch-main.js` and `content/twitch-bridge.js` are original code written for T2 Shield by Zix / T2 Development.
They use the publicly known approach of swapping a Twitch stream's ad-break playlist for an ad-free one (the same idea
used by community projects such as TwitchAdSolutions and Purple AdBlock), but **no code from those or any other projects
is included**. The module talks only to Twitch's own servers (`gql.twitch.tv`, `usher.ttvnw.net`, `*.ttvnw.net`),
using the Twitch web player's public client id. Twitch is a trademark of Twitch Interactive, Inc.; T2 Shield is not
affiliated with or endorsed by Twitch.
