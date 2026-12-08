# GitHub setup guide — T2 Shield 1.1.0

This folder is a ready-to-push repository. Nothing has been created on GitHub and nothing has been committed yet.
Replace `zixja` everywhere with your GitHub username.

## Repository settings

| Field | Value |
| --- | --- |
| **Repository name** | `t2-shield` |
| **Description (About)** | `T2 Shield - a fast, private Manifest V3 ad and tracker blocker for Chrome, Edge, Brave, Opera, Vivaldi and Firefox. No analytics, no remote code. By Zix \| T2 Development.` |
| **Website** | Leave empty for now. Later you can use a browser store listing URL (for example the Opera Add-ons or Chrome Web Store page) once it is published. |
| **Visibility** | Public (recommended for an open-source MIT project) |

### Topics (15)

```
ad-blocker
adblock
adblocking
tracker-blocker
privacy
manifest-v3
browser-extension
chrome-extension
firefox-addon
edge-extension
opera-extension
brave
declarative-net-request
content-blocker
easylist
```

Comma-separated, for pasting into the Topics box:

```
ad-blocker, adblock, adblocking, tracker-blocker, privacy, manifest-v3, browser-extension, chrome-extension, firefox-addon, edge-extension, opera-extension, brave, declarative-net-request, content-blocker, easylist
```

## Before you push: replace the username placeholder

Three files contain `zixja` in GitHub links:

- `README.md` (clone command)
- `CONTRIBUTING.md` (clone command)
- `CHANGELOG.md` (release link at the bottom)

Find and replace `zixja` with your GitHub username. Optionally, delete this `GITHUB_SETUP.md` before
committing if you don't want the setup guide in the public repository.

## Step 1 — Create the repository on github.com

1. Sign in to https://github.com and click **+** (top right) → **New repository**.
2. **Repository name:** `t2-shield`
3. **Description:** paste the About description above.
4. Choose **Public**.
5. **Do not** tick "Add a README", "Add .gitignore" or "Choose a license" — this folder already contains them.
6. Click **Create repository**.

## Step 2 — Commit and push from your PC

Open PowerShell (or Git Bash) in the repository folder:

```
cd C:\Users\nicom\Documents\T2_AdBlocker\GitHub_Repo\t2_shield_github
```

If this folder was copied without its hidden `.git` folder, initialise it first:

```
git init
```

Then:

```
git status
git add .
git status
git commit -m "T2 Shield 1.1.0"
git branch -M main
git remote add origin https://github.com/zixja/t2-shield.git
git push -u origin main
```

Check `git status` before committing: it should list the project files but **not** `node_modules/`, `packages/`,
`lists/` or `*.zip` (they are excluded by `.gitignore`).

Git will ask for your name and email the first time you commit if they are not configured:

```
git config --global user.name "Zix | T2 Development"
git config --global user.email "<the email you use on GitHub>"
```

(You can use your GitHub noreply address from GitHub → Settings → Emails if you don't want your real email public.)

## Step 3 — Fill in the About section

On the repository page, click the gear icon next to **About** (right side):

- Paste the **Description**.
- Add the **Topics** listed above.
- Leave **Website** empty for now.

## Step 4 — Create the v1.1.0 Release

1. On the repository page, click **Releases** (right side) → **Create a new release**.
2. Click **Choose a tag**, type `v1.1.0`, and choose **Create new tag: v1.1.0 on publish**.
3. **Release title:** `T2 Shield 1.1.0`
4. **Description** (suggested):

   ```
   First release of T2 Shield — a fast, private Manifest V3 ad and tracker blocker by Zix | T2 Development.

   Downloads
   - t2-shield-chromium-1.1.0.zip — Chrome, Edge, Brave, Opera, Vivaldi (unzip, then Load unpacked)
   - t2-shield-firefox-1.1.0.zip — Firefox 128+ (about:debugging → Load Temporary Add-on)

   See CHANGELOG.md for details and README.md for installation instructions.
   ```

5. Under **Attach binaries**, drag in these two files from `C:\Users\nicom\Documents\T2_AdBlocker\`:
   - `t2-shield-chromium-1.1.0.zip`
   - `t2-shield-firefox-1.1.0.zip`
6. Click **Publish release**.

> Note: the zips in `C:\Users\nicom\Documents\T2_AdBlocker\` were built before the license change to MIT, so they may
> still contain the old "all rights reserved" LICENSE file. If you want the release to ship the MIT LICENSE, the
> privacy policy and the GPL-3.0 text, rebuild them from this repository:
>
> ```
> python tools/build.py
> ```
>
> and attach `packages\t2-shield-chromium-1.1.0.zip` and `packages\t2-shield-firefox-1.1.0.zip` from this folder instead.

## Step 5 — Enable private vulnerability reporting

1. Open the repository → **Settings** tab.
2. In the left sidebar, under **Security**, click **Advanced Security** (on some accounts: **Code security**).
3. Find **Private vulnerability reporting** and click **Enable**.

This lets people report security problems privately, as described in `SECURITY.md`.

## Optional

- **Labels:** the "Filter issue" template uses a `filter` label, which new repositories don't have by default.
  Create it under **Issues → Labels → New label** (name `filter`). If it's missing, the template still works; the issue just gets no label.

- **Social preview image:** Settings → General → Social preview → upload `docs/images/banner.png`.
- **License detection:** GitHub shows the license detected from the root `LICENSE` file. Because `LICENSE` also
  contains the scope note about the EasyList-derived filter data, GitHub may label it "Other" instead of "MIT".
  The README license section and the MIT badge explain the licensing.
