// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
// T2 Shield Twitch module in real Firefox (selenium + geckodriver) against the local
// Twitch stand-in. Env: FIREFOX_BIN, GECKODRIVER_PATH. Expects the firefox zip built.
// Developed by Zix - T2 Development
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { startTwitchMock } from './twitch-mock.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ZIP = fs.readdirSync(path.join(ROOT, 'packages')).filter((f) => /^t2-shield-firefox-.*\.zip$/.test(f)).map((f) => path.join(ROOT, 'packages', f))[0];
const UUID = '5d3c2f10-1c5e-4a77-9a61-7b2f0a1c9e11';
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, cond, detail = '') { results.push({ name, ok: !!cond }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -> ' + detail : ''}`); }

const mock = await startTwitchMock();
const opts = new firefox.Options();
opts.setBinary(process.env.FIREFOX_BIN);
opts.addArguments('-headless');
opts.setAcceptInsecureCerts(true);
opts.setPreference('network.proxy.type', 1);
opts.setPreference('network.proxy.ssl', '127.0.0.1');
opts.setPreference('network.proxy.ssl_port', mock.proxyPort);
opts.setPreference('network.proxy.http', '127.0.0.1');
opts.setPreference('network.proxy.http_port', mock.proxyPort);
opts.setPreference('network.stricttransportsecurity.preloadlist', false);
opts.setPreference('extensions.webextensions.uuids', JSON.stringify({ 't2-shield@t2development': UUID }));
const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(opts)
  .setFirefoxService(new firefox.ServiceBuilder(process.env.GECKODRIVER_PATH)).build();

async function run() {
  mock.hits.length = 0; mock.gqlHeaders.length = 0;
  await driver.get('https://www.twitch.tv/t2mock');
  for (let i = 0; i < 40; i++) {
    const done = await driver.executeScript('return (window.__log||[]).some(m => m.kind === "media" || m.kind === "error")');
    if (done) break;
    await sleep(300);
  }
  const st = await driver.executeScript(`return { log: window.__log, leaked: window.__leaked, name: window.__workerName,
    attr: document.documentElement.getAttribute('data-t2-twitch'), state: document.documentElement.getAttribute('data-t2-twitch-state') }`);
  return { ...st, gql: [...mock.gqlHeaders], hits: [...mock.hits] };
}
async function openOptions() {
  const before = await driver.getAllWindowHandles();
  await driver.setContext(firefox.Context.CHROME);
  await driver.executeScript(`const t = gBrowser.addTab(arguments[0], {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()}); gBrowser.selectedTab = t;`, `moz-extension://${UUID}/options/options.html`);
  await driver.setContext(firefox.Context.CONTENT);
  await sleep(1200);
  const fresh = (await driver.getAllWindowHandles()).find((h) => !before.includes(h));
  await driver.switchTo().window(fresh);
  return fresh;
}
try {
  const id = await driver.installAddon(ZIP, true);
  check('FT1 add-on installed in Firefox ' + (await driver.getCapabilities()).get('browserVersion'), !!id);
  await sleep(2000);
  const main = (await driver.getAllWindowHandles())[0];
  let r = await run();
  const media = (r.log || []).find((m) => m.kind === 'media');
  check('FT2 MAIN-world script + bridge ran on twitch.tv (worker hooked)', r.attr === 'on' && r.state === 'ad-backup', JSON.stringify({ attr: r.attr, state: r.state, log: r.log }));
  check('FT3 stitched-ad playlist replaced with the ad-free backup inside the worker', media && media.text === mock.liveText, media ? media.text.slice(0, 80) : '');
  const tok = r.gql.find((g) => g.token);
  check('FT4 GQL token request used page Client-ID, no Authorization', tok && tok.clientId === 'mock-page-client' && tok.auth === null, JSON.stringify(r.gql));
  check('FT5 no T2 Shield messages leaked to Twitch handlers; Worker.name intact', (r.leaked || []).length === 0 && r.name === 'Worker');
  const opt = await openOptions();
  await driver.executeScript(`document.getElementById('opt-twitch').click()`); await sleep(800);
  await driver.switchTo().window(opt); await driver.close(); await driver.switchTo().window(main);
  r = await run();
  const m2 = (r.log || []).find((m) => m.kind === 'media');
  check('FT6 "Block Twitch ads" off: playlist untouched', r.attr === 'off' && m2 && m2.text === mock.adText && !r.gql.some((g) => g.token), JSON.stringify({ attr: r.attr }));
} catch (e) { console.error('HARNESS ERROR', e); check('harness', false, String(e)); }
await driver.quit().catch(() => {});
mock.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} Firefox Twitch checks passed`);
process.exit(failed.length ? 1 : 0);
