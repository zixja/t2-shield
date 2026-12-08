// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
/*
 * T2 Shield - content script (document_start, top frame only).
 * The cosmetic stylesheets are injected by the browser from the manifest.
 * Their selectors only apply while <html> lacks data-t2-shield-off, so this
 * script just sets/removes that attribute for allowlisted sites or when the
 * user has switched protection off. It reads local settings only.
 * Developed by Zix - T2 Development
 */
(function () {
  'use strict';
  const api = globalThis.browser || globalThis.chrome;
  const ATTR = 'data-t2-shield-off';

  function apply(settings) {
    const root = document.documentElement;
    if (!root) return;
    if (T2.isOffFor(location.hostname, settings)) root.setAttribute(ATTR, '');
    else root.removeAttribute(ATTR);
  }

  async function init() {
    try {
      apply(await T2.getSettings());
    } catch (e) { /* leave hiding on (fail closed) */ }
  }
  init();

  try {
    api.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[T2.SETTINGS_KEY]) {
        apply(T2.sanitizeSettings(changes[T2.SETTINGS_KEY].newValue));
      }
    });
  } catch (e) { /* ignore */ }

  // Lets the popup scope its blocked-count to the current page load.
  try {
    api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (sender.id !== api.runtime.id || !msg || msg.type !== 't2:pageinfo') return false;
      sendResponse({ timeOrigin: performance.timeOrigin });
      return false;
    });
  } catch (e) { /* ignore */ }
})();
