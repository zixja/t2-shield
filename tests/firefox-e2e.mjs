// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
// T2 Shield end-to-end test in real Firefox via selenium-webdriver + geckodriver.
// Env: FIREFOX_BIN, GECKODRIVER_PATH. Expects ./packages/firefox-1.0.0 zip built.
// Developed by Zix - T2 Development
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ZIP = fs.readdirSync(path.join(ROOT, 'packages')).filter((f) => /^t2-shield-firefox-.*\.zip$/.test(f)).map((f) => path.join(ROOT, 'packages', f))[0];
const UUID = '5d3c2f10-1c5e-4a77-9a61-7b2f0a1c9e11';
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, cond, detail = '') { results.push({ name, ok: !!cond }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -> ' + detail : ''}`); }

const hits = []; let PORT = 0;
const server = http.createServer((req, res) => {
  hits.push((req.headers.host || '').split(':')[0] + req.url.split('?')[0]);
  if (req.url.startsWith('/page')) {
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><html><body>
      <div class="adsbygoogle" id="cos-ad" style="height:50px">AD</div><div id="cos-ctl" style="height:50px">CONTENT</div>
      <script>window.__flags={};</script>
      <script src="http://pagead2.googlesyndication.com:${PORT}/ads.js"></script>
      <script src="http://123count.com:${PORT}/analytics.js"></script>
      <script src="http://benign-cdn.example:${PORT}/lib.js"></script>
      <img src="http://adnxs.com:${PORT}/ad.gif"></body></html>`);
  } else if (req.url.endsWith('.js')) {
    res.setHeader('content-type', 'application/javascript');
    res.end(`window.__flags.${req.url.includes('ads') ? 'ads' : req.url.includes('analytics') ? 'analytics' : 'lib'}=true;`);
  } else { res.setHeader('content-type', 'image/gif'); res.end(Buffer.from('R0lGODlhAQABAAAAACw=', 'base64')); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
PORT = server.address().port;

const opts = new firefox.Options();
opts.setBinary(process.env.FIREFOX_BIN);
opts.addArguments('-headless');
opts.setPreference('network.dns.localDomains', 'testsite.example,other-site.example,benign-cdn.example,pagead2.googlesyndication.com,123count.com,adnxs.com');
opts.setPreference('extensions.webextensions.uuids', JSON.stringify({ 't2-shield@t2development': UUID }));
opts.setPreference('network.stricttransportsecurity.preloadlist', false);
opts.setPreference('dom.security.https_first', false);
const service = new firefox.ServiceBuilder(process.env.GECKODRIVER_PATH);
const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(opts).setFirefoxService(service).build();

async function openExt(pagePath) {
  // Marionette refuses driver.get(moz-extension://...), so open a tab from chrome context.
  const before = await driver.getAllWindowHandles();
  await driver.setContext(firefox.Context.CHROME);
  await driver.executeScript(`const t = gBrowser.addTab(arguments[0], {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()}); gBrowser.selectedTab = t;`, `moz-extension://${UUID}/${pagePath}`);
  await driver.setContext(firefox.Context.CONTENT);
  await sleep(1200);
  const after = await driver.getAllWindowHandles();
  const fresh = after.find((h) => !before.includes(h));
  await driver.switchTo().window(fresh);
  return fresh;
}
async function closeExt(handle, back) {
  await driver.switchTo().window(handle); await driver.close(); await driver.switchTo().window(back);
}
async function loadPage(host) {
  hits.length = 0;
  await driver.get(`http://${host}:${PORT}/page`);
  await sleep(1500);
  return driver.executeScript(`return {flags: window.__flags, ad: getComputedStyle(document.getElementById('cos-ad')).display,
    ctl: getComputedStyle(document.getElementById('cos-ctl')).display, off: document.documentElement.hasAttribute('data-t2-shield-off')}`)
    .then((s) => ({ ...s, hits: [...hits] }));
}
try {
  const id = await driver.installAddon(ZIP, true);
  check('F1 add-on installed temporarily in Firefox ' + (await driver.getCapabilities()).get('browserVersion'), !!id, String(id));
  await sleep(2000);
  let s = await loadPage('testsite.example');
  check('F2 ad script blocked', !s.flags.ads && !s.hits.some((h) => h.startsWith('pagead2')), JSON.stringify(s.flags));
  check('F3 tracker script blocked', !s.flags.analytics && !s.hits.some((h) => h.startsWith('123count')));
  check('F4 ad image blocked', !s.hits.some((h) => h.startsWith('adnxs.com')));
  check('F5 benign script loads, page loads', s.flags.lib === true && s.hits.some((h) => h.startsWith('testsite.example/page')));
  check('F6 cosmetic hiding works (ad div hidden, content visible)', s.ad === 'none' && s.ctl === 'block', JSON.stringify({ ad: s.ad, ctl: s.ctl, off: s.off }));

  const main = (await driver.getAllWindowHandles())[0];
  let ext = await openExt('options/options.html');
  const add = async (v) => { await driver.executeScript(`document.getElementById('add-input').value=${JSON.stringify(v)}; document.getElementById('add-form').requestSubmit();`); await sleep(800); return driver.executeScript(`return document.getElementById('error').textContent`); };
  const bad = await add('*.evil.com');
  check('F7 options rejects invalid entry', bad.length > 0, bad);
  const ok = await add('https://www.testsite.example/x');
  const items = await driver.executeScript(`return [...document.querySelectorAll('#list .host')].map(e=>e.textContent)`);
  check('F8 options adds allowlist entry', ok === '' && JSON.stringify(items) === '["testsite.example"]', JSON.stringify(items));
  const dyn = await driver.executeAsyncScript(`const cb=arguments[arguments.length-1]; browser.declarativeNetRequest.getDynamicRules().then(cb, e=>cb('ERR '+e.message))`);
  check('F9 dynamic allowAllRequests rule present', Array.isArray(dyn) && dyn.length === 1 && dyn[0].action.type === 'allowAllRequests', JSON.stringify(dyn));
  await closeExt(ext, main);
  s = await loadPage('testsite.example');
  check('F10 allowlisted site: ads/trackers pass, cosmetic off', s.flags.ads && s.flags.analytics && s.off && s.ad !== 'none', JSON.stringify(s));
  s = await loadPage('other-site.example');
  check('F11 other site still protected', !s.flags.ads && s.ad === 'none');

  ext = await openExt('options/options.html');
  await driver.executeScript(`document.querySelector('#list button').click()`); await sleep(800);
  await closeExt(ext, main);
  s = await loadPage('testsite.example');
  check('F12 after Remove the site is protected again', !s.flags.ads && s.ad === 'none');

  ext = await openExt('options/options.html');
  await driver.executeScript(`document.getElementById('opt-enabled').click()`); await sleep(800);
  await closeExt(ext, main);
  s = await loadPage('testsite.example');
  check('F13 master switch off: everything loads, cosmetic off', s.flags.ads && s.flags.analytics && s.off && s.ad !== 'none', JSON.stringify(s));
  ext = await openExt('options/options.html');
  await driver.executeScript(`document.getElementById('opt-enabled').click()`); await sleep(800);
  await closeExt(ext, main);
  s = await loadPage('testsite.example');
  check('F14 master switch on again: blocked', !s.flags.ads);

  // count APIs available in Firefox?
  ext = await openExt('popup/popup.html');
  const apis = await driver.executeScript(`return {getMatchedRules: typeof browser.declarativeNetRequest.getMatchedRules, setExtensionActionOptions: typeof browser.declarativeNetRequest.setExtensionActionOptions, siteText: document.getElementById('site-host').textContent, count: document.getElementById('count').textContent}`);
  console.log('INFO  Firefox API availability from popup page:', JSON.stringify(apis));
} catch (e) { console.error('HARNESS ERROR', e); check('harness', false, String(e)); }
await driver.quit().catch(() => {});
server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} Firefox checks passed`);
process.exit(failed.length ? 1 : 0);
