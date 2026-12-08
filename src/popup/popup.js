// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
/* T2 Shield popup. Developed by Zix - T2 Development */
'use strict';
const api = globalThis.browser || globalThis.chrome;
const $ = (id) => document.getElementById(id);

let tab = null;      // active tab
let siteHost = null; // hostname (without www.) or null if unsupported page
let settings = T2.defaults();

function showError(msg) { $('error').textContent = msg || ''; }

async function send(patch) {
  showError('');
  let res;
  try {
    res = await api.runtime.sendMessage({ type: 't2:update', patch });
  } catch (e) {
    res = { ok: false, error: 'Could not reach the extension background: ' + (e && e.message ? e.message : e) };
  }
  if (!res || !res.ok) {
    showError((res && res.error) || 'Something went wrong.');
    await refresh();
    return false;
  }
  settings = res.settings;
  return true;
}

async function reloadTab() {
  try { if (tab && tab.id != null) await api.tabs.reload(tab.id); } catch (e) { /* ignore */ }
}

async function pageStartTime() {
  // Ask the content script when this document started, so matches from earlier
  // navigations in the same tab are not counted. Optional: falls back to "all recent".
  try {
    const res = await api.tabs.sendMessage(tab.id, { type: 't2:pageinfo' });
    return res && typeof res.timeOrigin === 'number' ? res.timeOrigin : 0;
  } catch (e) { return 0; }
}

async function readCount() {
  // Preferred: declarativeNetRequest.getMatchedRules for this tab. It works for
  // the tab the user just opened the popup on (activeTab). Rules matched by the
  // dynamic allowlist rule are excluded; only blocking matches are counted.
  if (!tab || tab.id == null) return null;
  const dnr = api.declarativeNetRequest;
  try {
    if (dnr && dnr.getMatchedRules) {
      const res = await dnr.getMatchedRules({ tabId: tab.id, minTimeStamp: await pageStartTime() });
      const infos = (res && res.rulesMatchedInfo) || [];
      return infos.filter((i) => i.rule && i.rule.rulesetId !== '_dynamic').length;
    }
  } catch (e) { /* not permitted here; try the badge */ }
  // Fallback: a numeric toolbar badge (displayActionCountAsBadgeText), where readable.
  try {
    if (api.action && api.action.getBadgeText) {
      const text = await api.action.getBadgeText({ tabId: tab.id });
      if (/^\d+$/.test(text)) return parseInt(text, 10);
    }
  } catch (e) { /* ignore */ }
  return null;
}

async function refresh() {
  try { settings = await T2.getSettings(); } catch (e) { showError('Could not read settings.'); }
  const g = $('toggle-global');
  g.checked = settings.enabled;
  $('global-state').textContent = settings.enabled ? 'On – blocking ads and trackers' : 'Off – nothing is blocked';

  const s = $('toggle-site');
  if (!siteHost) {
    s.disabled = true; s.checked = false;
    $('site-host').textContent = 'Not available on this page';
  } else {
    $('site-host').textContent = siteHost;
    s.disabled = !settings.enabled;
    s.checked = settings.enabled && !T2.isAllowlisted(siteHost, settings.allowlist);
  }

  const onTwitch = !!siteHost && (siteHost === 'twitch.tv' || siteHost.endsWith('.twitch.tv'));
  $('twitch-row').hidden = !onTwitch;
  if (onTwitch) {
    const t = $('toggle-twitch');
    t.disabled = !settings.enabled;
    t.checked = settings.enabled && settings.twitch;
    $('twitch-state').textContent = !settings.enabled ? 'Off – protection is off'
      : settings.twitch ? 'On – skipping stream ads' : 'Off – Twitch ads play';
  }

  const n = settings.enabled ? await readCount() : 0;
  $('count').textContent = n === null ? '–' : n.toLocaleString();
  $('count-label').textContent = n === null ? 'count not available here' : 'blocked on this page';
}

async function init() {
  $('version').textContent = 'v' + api.runtime.getManifest().version;
  try {
    const tabs = await api.tabs.query({ active: true, currentWindow: true });
    tab = tabs && tabs[0] ? tabs[0] : null;
    if (tab && tab.url) {
      const u = new URL(tab.url);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        const r = T2.normalizeHost(u.hostname); // ports are fine on a live tab; only the hostname is kept
        siteHost = r.ok ? r.host : null;
      }
    }
  } catch (e) { /* no tab info */ }

  $('toggle-global').addEventListener('change', async (ev) => {
    const ok = await send({ enabled: ev.target.checked });
    if (ok) { await refresh(); await reloadTab(); }
  });
  $('toggle-site').addEventListener('change', async (ev) => {
    if (!siteHost) return;
    const ok = await send(ev.target.checked ? { allowRemove: siteHost } : { allowAdd: siteHost });
    if (ok) { await refresh(); await reloadTab(); }
  });
  $('toggle-twitch').addEventListener('change', async (ev) => {
    const ok = await send({ twitch: ev.target.checked });
    if (ok) { await refresh(); await reloadTab(); }
  });
  $('open-options').addEventListener('click', () => {
    api.runtime.openOptionsPage();
    window.close();
  });
  await refresh();
}

init().catch((e) => showError('Unexpected error: ' + (e && e.message ? e.message : e)));
