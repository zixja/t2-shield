// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
/*
 * T2 Shield - Twitch settings bridge (isolated content-script world, twitch.tv only).
 * The Twitch module runs in the page's MAIN world, which cannot read extension
 * storage, so this script publishes the "Block Twitch ads" state as an
 * attribute on <html>: data-t2-twitch="on" | "off". It reads local settings only.
 * Developed by Zix - T2 Development
 */
(function () {
  'use strict';
  const api = globalThis.browser || globalThis.chrome;
  const ATTR = 'data-t2-twitch';

  function apply(settings) {
    const root = document.documentElement;
    if (!root) return;
    const on = settings.enabled && settings.twitch && !T2.isAllowlisted(location.hostname, settings.allowlist);
    root.setAttribute(ATTR, on ? 'on' : 'off');
  }

  T2.getSettings().then(apply, () => { /* leave default (on) */ });

  try {
    api.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[T2.SETTINGS_KEY]) apply(T2.sanitizeSettings(changes[T2.SETTINGS_KEY].newValue));
    });
  } catch (e) { /* ignore */ }
})();
