# Third-party notices

T2 Shield's own code (everything outside `src/rules/` and `src/content/cosmetic-easylist.css`) was written by
Zix / T2 Development. The **filter data** shipped in the extension is derived from the public lists below.
It is *not* original work of Zix or T2 Development.

## EasyList and EasyPrivacy

- Project: https://easylist.to/  (repository: https://github.com/easylist)
- Authors: "The EasyList authors" (https://easylist.to/)
- Snapshots used (downloaded 2026-12-08):
  - EasyList — Version 202612080833 (last modified 08 Dec 2026 08:33 UTC)
  - EasyPrivacy — Version 202612080827 (last modified 08 Dec 2026 08:27 UTC)
- Licence: dual licensed under the GNU General Public License v3 (or later) **or** the
  Creative Commons Attribution-ShareAlike 3.0 Unported licence (or later), at your option.
  See https://easylist.to/pages/licence.html
  - GPLv3: https://www.gnu.org/licenses/gpl-3.0.html
  - CC BY-SA 3.0: https://creativecommons.org/licenses/by-sa/3.0/
- What was derived:
  - `rules/ads.json`      — network filters from EasyList converted to declarativeNetRequest rules.
  - `rules/trackers.json` — network filters from EasyPrivacy converted to declarativeNetRequest rules.
  - `content/cosmetic-easylist.css` — generic element-hiding selectors from EasyList converted to CSS.
- Changes made: filters were converted from Adblock Plus syntax to declarativeNetRequest JSON / CSS by
  `tools/convert_lists.py`; filters that cannot be expressed (regular expressions, redirects, popups, etc.)
  were dropped; many plain-domain filters were merged into grouped rules.
- Because of the ShareAlike terms, these derived files remain available under the same licence terms
  (CC BY-SA 3.0 or GPLv3) as the lists they come from.

## Peter Lowe's Ad and tracking server list

- Project: https://pgl.yoyo.org/adservers/
- Author: Peter Lowe
- Snapshot used: plain hostname list downloaded 2026-12-08 (3,578 valid hostnames).
- Licence: the list page does not state a formal licence; it invites others to
  "combine this list with yours or lists from other sites and put it up on the web". Hostnames are merged into
  `rules/ads.json`. If you intend to redistribute this package commercially, confirm terms with the author.

## Regenerating

```
python3 tools/fetch_lists.py     # re-download the lists into ./lists
python3 tools/convert_lists.py   # regenerate src/rules/*.json and src/content/cosmetic-*.css
```
After regenerating, update the snapshot versions in this file (they are printed in `tools/build-report.json`).
