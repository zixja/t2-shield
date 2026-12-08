// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
/*
 * T2 Shield - shared helpers (settings schema, hostname validation).
 * Loaded as a classic script by the background worker, popup, options page
 * and content script. No network access, no eval, no remote code.
 * Developed by Zix - T2 Development
 */
(function (root) {
  'use strict';

  const api = root.browser || root.chrome;
  const SETTINGS_KEY = 't2settings';
  const RULESET_IDS = ['ads', 'trackers'];
  const MAX_ALLOWLIST = 500;
  // Entries that would allow whole registries (no public-suffix list is bundled).
  const BLOCKED_SUFFIXES = new Set([
    'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.jp', 'co.nz',
    'co.in', 'co.za', 'com.br', 'com.cn', 'com.mx', 'com.tr', 'com.sg', 'com.hk', 'co.kr'
  ]);
  const LABEL_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)$/;

  function defaults() {
    return { enabled: true, allowlist: [], rulesets: { ads: true, trackers: true }, twitch: true };
  }

  /**
   * Validate and normalise a user-supplied site (hostname or URL).
   * Returns { ok: true, host } or { ok: false, error }.
   */
  function normalizeHost(input) {
    if (typeof input !== 'string') return { ok: false, error: 'Enter a site such as example.com.' };
    let s = input.trim().toLowerCase();
    if (!s) return { ok: false, error: 'Enter a site such as example.com.' };
    if (s.length > 2048) return { ok: false, error: 'That entry is too long.' };
    if (/[\s\u0000-\u001f"'<>\\^`{|}*]/.test(s)) {
      return { ok: false, error: 'Wildcards, spaces and special characters are not allowed.' };
    }
    let host;
    try {
      const withScheme = /^[a-z][a-z0-9+.-]*:\/\//.test(s) ? s : 'http://' + s.replace(/^\/\//, '');
      const u = new URL(withScheme);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        return { ok: false, error: 'Only http and https sites can be allowlisted.' };
      }
      if (u.username || u.password) return { ok: false, error: 'Remove the username/password from the address.' };
      if (u.port) return { ok: false, error: 'Remove the port number.' };
      host = u.hostname; // URL() lower-cases and punycodes IDN names
    } catch (e) {
      return { ok: false, error: 'That does not look like a valid site.' };
    }
    host = host.replace(/\.$/, '');
    if (host.startsWith('www.')) host = host.slice(4);
    if (host.length < 1 || host.length > 253) return { ok: false, error: 'That does not look like a valid site.' };
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':') || host.startsWith('[')) {
      return { ok: false, error: 'IP addresses are not supported. Use a domain name.' };
    }
    const labels = host.split('.');
    if (!labels.every((l) => LABEL_RE.test(l))) return { ok: false, error: 'That does not look like a valid site.' };
    if (labels.length < 2 && host !== 'localhost') {
      return { ok: false, error: 'Enter a full domain such as example.com.' };
    }
    if (BLOCKED_SUFFIXES.has(host)) return { ok: false, error: 'That is a public suffix, not a site.' };
    const tld = labels[labels.length - 1];
    if (host !== 'localhost' && !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(tld)) {
      return { ok: false, error: 'That does not look like a valid site.' };
    }
    return { ok: true, host };
  }

  /** True if `host` equals an allowlist entry or is a subdomain of one. */
  function isAllowlisted(host, list) {
    if (typeof host !== 'string' || !Array.isArray(list)) return false;
    const h = host.toLowerCase();
    return list.some((e) => h === e || h.endsWith('.' + e));
  }

  /** Coerce whatever is in storage into a valid settings object. */
  function sanitizeSettings(raw) {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const out = d;
    if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled;
    if (typeof raw.twitch === 'boolean') out.twitch = raw.twitch;
    if (raw.rulesets && typeof raw.rulesets === 'object') {
      for (const id of RULESET_IDS) {
        if (typeof raw.rulesets[id] === 'boolean') out.rulesets[id] = raw.rulesets[id];
      }
    }
    if (Array.isArray(raw.allowlist)) {
      const seen = new Set();
      for (const e of raw.allowlist) {
        const r = normalizeHost(String(e));
        if (r.ok && !seen.has(r.host) && seen.size < MAX_ALLOWLIST) seen.add(r.host);
      }
      out.allowlist = Array.from(seen).sort();
    }
    return out;
  }

  async function getSettings() {
    const res = await api.storage.local.get(SETTINGS_KEY);
    return sanitizeSettings(res && res[SETTINGS_KEY]);
  }

  async function saveSettings(settings) {
    await api.storage.local.set({ [SETTINGS_KEY]: sanitizeSettings(settings) });
  }

  /** Is protection off for this page host given the settings? (used by the content script) */
  function isOffFor(host, settings) {
    return !settings.enabled || isAllowlisted(host, settings.allowlist);
  }

  root.T2 = {
    SETTINGS_KEY, RULESET_IDS, MAX_ALLOWLIST,
    defaults, normalizeHost, isAllowlisted, sanitizeSettings, getSettings, saveSettings, isOffFor
  };
})(globalThis);
