// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
/*
 * T2 Shield - background (service worker in Chromium, event page in Firefox).
 *
 * Source of truth: chrome.storage.local["t2settings"].
 * reconcile() makes the browser match it:
 *   - enables/disables the static rulesets (ads, trackers),
 *   - maintains ONE dynamic allowAllRequests rule listing allowlisted sites.
 * Developed by Zix - T2 Development
 */
'use strict';
if (typeof importScripts === 'function') importScripts('../lib/common.js'); // Chromium service worker

const api = globalThis.browser || globalThis.chrome;
const dnr = api.declarativeNetRequest;
const ALLOW_RULE_ID = 1;
const ALLOW_RULE_PRIORITY = 100;

let queue = Promise.resolve();
/** Serialise every state change so concurrent messages cannot interleave. */
function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

function sameSet(a, b) {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

async function reconcile() {
  const s = await T2.getSettings();

  // 1) static rulesets
  const want = s.enabled ? T2.RULESET_IDS.filter((id) => s.rulesets[id]) : [];
  const have = await dnr.getEnabledRulesets();
  const enableRulesetIds = want.filter((id) => !have.includes(id));
  const disableRulesetIds = have.filter((id) => !want.includes(id));
  if (enableRulesetIds.length || disableRulesetIds.length) {
    await dnr.updateEnabledRulesets({ enableRulesetIds, disableRulesetIds });
  }

  // 2) dynamic allowlist rule
  const existing = await dnr.getDynamicRules();
  const current = existing.find((r) => r.id === ALLOW_RULE_ID);
  const currentHosts = (current && current.condition && current.condition.requestDomains) || [];
  const stale = existing.filter((r) => r.id !== ALLOW_RULE_ID).map((r) => r.id);
  if (!sameSet(currentHosts, s.allowlist) || stale.length) {
    const addRules = s.allowlist.length
      ? [{
          id: ALLOW_RULE_ID,
          priority: ALLOW_RULE_PRIORITY,
          action: { type: 'allowAllRequests' },
          condition: { requestDomains: s.allowlist, resourceTypes: ['main_frame', 'sub_frame'] }
        }]
      : [];
    await dnr.updateDynamicRules({ removeRuleIds: existing.map((r) => r.id), addRules });
  }

  // 3) per-tab blocked count on the toolbar badge (not supported everywhere)
  try {
    if (dnr.setExtensionActionOptions) {
      await dnr.setExtensionActionOptions({ displayActionCountAsBadgeText: true });
    }
  } catch (e) { /* optional feature */ }
}

/** Apply a validated patch from the popup/options UI; roll back on failure. */
async function applyPatch(patch) {
  const prev = await T2.getSettings();
  const next = T2.sanitizeSettings(JSON.parse(JSON.stringify(prev)));

  if (patch && typeof patch === 'object') {
    if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
    if (typeof patch.twitch === 'boolean') next.twitch = patch.twitch;
    if (patch.rulesets && typeof patch.rulesets === 'object') {
      for (const id of T2.RULESET_IDS) {
        if (typeof patch.rulesets[id] === 'boolean') next.rulesets[id] = patch.rulesets[id];
      }
    }
    if (typeof patch.allowAdd === 'string') {
      const r = T2.normalizeHost(patch.allowAdd);
      if (!r.ok) return { ok: false, error: r.error };
      if (!next.allowlist.includes(r.host)) {
        if (next.allowlist.length >= T2.MAX_ALLOWLIST) {
          return { ok: false, error: 'Allowlist is full (' + T2.MAX_ALLOWLIST + ' sites).' };
        }
        next.allowlist.push(r.host);
      }
    }
    if (typeof patch.allowRemove === 'string') {
      const r = T2.normalizeHost(patch.allowRemove);
      if (r.ok) next.allowlist = next.allowlist.filter((h) => h !== r.host);
    }
    if (patch.allowClear === true) next.allowlist = [];
  }

  await T2.saveSettings(next);
  try {
    await reconcile();
  } catch (err) {
    await T2.saveSettings(prev);
    try { await reconcile(); } catch (e2) { /* nothing more we can do */ }
    return { ok: false, error: 'Could not apply the change: ' + (err && err.message ? err.message : String(err)) };
  }
  return { ok: true, settings: await T2.getSettings() };
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only accept messages from our own extension pages (not content scripts or other extensions).
  if (sender.id !== api.runtime.id || !msg || msg.type !== 't2:update') return false;
  if (sender.tab && sender.url && !sender.url.startsWith(api.runtime.getURL(''))) return false;
  enqueue(() => applyPatch(msg.patch)).then(sendResponse, (e) =>
    sendResponse({ ok: false, error: String(e && e.message ? e.message : e) }));
  return true; // async response
});

api.runtime.onInstalled.addListener(() => {
  enqueue(async () => {
    const s = await T2.getSettings();
    await T2.saveSettings(s); // writes defaults on first install, cleans bad data otherwise
    await reconcile();
  }).catch((e) => console.error('[T2 Shield] install error:', e));
});

api.runtime.onStartup.addListener(() => {
  enqueue(reconcile).catch((e) => console.error('[T2 Shield] startup error:', e));
});

// Also reconcile whenever the worker wakes (cheap; only writes on drift).
enqueue(reconcile).catch((e) => console.error('[T2 Shield] reconcile error:', e));
