// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
/* T2 Shield options page. Developed by Zix - T2 Development */
'use strict';
const api = globalThis.browser || globalThis.chrome;
const $ = (id) => document.getElementById(id);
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
  if (!res || !res.ok) { showError((res && res.error) || 'Something went wrong.'); await render(); return false; }
  settings = res.settings;
  await render();
  return true;
}

async function render() {
  try { settings = await T2.getSettings(); } catch (e) { showError('Could not read settings.'); }
  $('opt-enabled').checked = settings.enabled;
  for (const id of T2.RULESET_IDS) {
    const el = $('opt-' + id);
    el.checked = settings.rulesets[id];
    el.disabled = !settings.enabled;
  }
  $('opt-twitch').checked = settings.twitch;
  $('opt-twitch').disabled = !settings.enabled;
  const list = $('list');
  list.textContent = '';
  for (const host of settings.allowlist) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.className = 'host';
    span.textContent = host; // textContent only: never innerHTML with user data
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn danger';
    btn.textContent = 'Remove';
    btn.setAttribute('aria-label', 'Remove ' + host);
    btn.addEventListener('click', () => send({ allowRemove: host }));
    li.append(span, btn);
    list.append(li);
  }
  $('empty').hidden = settings.allowlist.length > 0;
  $('clear').hidden = settings.allowlist.length === 0;
}

$('opt-enabled').addEventListener('change', (e) => send({ enabled: e.target.checked }));
for (const id of T2.RULESET_IDS) {
  $('opt-' + id).addEventListener('change', (e) => send({ rulesets: { [id]: e.target.checked } }));
}
$('opt-twitch').addEventListener('change', (e) => send({ twitch: e.target.checked }));
$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('add-input');
  const check = T2.normalizeHost(input.value);
  if (!check.ok) { showError(check.error); return; }
  if (await send({ allowAdd: check.host })) { input.value = ''; input.focus(); }
});
$('clear').addEventListener('click', () => {
  if (window.confirm('Remove all allowlisted sites?')) send({ allowClear: true });
});
api.storage.onChanged.addListener((c, area) => { if (area === 'local' && c[T2.SETTINGS_KEY]) render(); });

$('version').textContent = 'v' + api.runtime.getManifest().version;
render();
