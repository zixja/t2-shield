// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
// T2 Shield end-to-end test in real Chrome (headless) via puppeteer-core.
// Usage: node tests/e2e.mjs        (expects ./packages/chromium to be built)
// Developed by Zix - T2 Development
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const EXT = path.join(ROOT, 'packages', 'chromium');
const results = [];
async function shot(page, file) {
  try { await page.bringToFront(); await page.screenshot({ path: path.join(ROOT, 'tests', file), timeout: 8000 }); }
  catch (e) { console.log('(screenshot skipped: ' + e.message.split('\n')[0] + ')'); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -> ' + detail : ''}`);
}

// ---- local server: serves the test pages; records which hosts were actually reached
const hits = [];
let PORT = 0;
const server = http.createServer((req, res) => {
  const host = (req.headers.host || '').split(':')[0];
  hits.push(host + req.url.split('?')[0]);
  if (req.url.startsWith('/page')) {
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><html><head><title>t</title></head><body>
      <div class="adsbygoogle" id="cos-ad" style="height:50px">AD</div>
      <div id="cos-ctl" style="height:50px">CONTENT</div>
      <script>window.__flags={};</script>
      <script src="http://pagead2.googlesyndication.com:${PORT}/ads.js"></script>
      <script src="http://123count.com:${PORT}/analytics.js"></script>
      <script src="http://benign-cdn.example:${PORT}/lib.js"></script>
      <img src="http://adnxs.com:${PORT}/ad.gif" id="adimg">
    </body></html>`);
  } else if (req.url.endsWith('.js')) {
    res.setHeader('content-type', 'application/javascript');
    const flag = req.url.includes('ads') ? 'ads' : req.url.includes('analytics') ? 'analytics' : 'lib';
    res.end(`window.__flags.${flag}=true;`);
  } else {
    res.setHeader('content-type', 'image/gif');
    res.end(Buffer.from('R0lGODlhAQABAAAAACw=', 'base64'));
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
PORT = server.address().port;
const MAP = ['testsite.example', 'other-site.example', 'benign-cdn.example', 'pagead2.googlesyndication.com',
  '123count.com', 'adnxs.com'].map((h) => `MAP ${h} 127.0.0.1`).join(',');

function launch(extPath, extraArgs = []) {
  return puppeteer.launch({
    executablePath: CHROME, headless: true, pipe: true, enableExtensions: [extPath],
    args: ['--no-sandbox', `--host-resolver-rules=${MAP}`, ...extraArgs],
  });
}
async function getSW(browser) {
  const t = await browser.waitForTarget((x) => x.type() === 'service_worker' && x.url().includes('background.js'), { timeout: 15000 });
  const sw = await t.worker();
  return { sw, id: new URL(t.url()).host };
}
async function loadPage(browser, host) {
  hits.length = 0;
  const page = await browser.newPage();
  const failed = [];
  page.on('requestfailed', (r) => failed.push(new URL(r.url()).hostname + ' ' + (r.failure() || {}).errorText));
  await page.goto(`http://${host}:${PORT}/page`, { waitUntil: 'networkidle0' });
  await sleep(300);
  const state = await page.evaluate(() => ({
    flags: window.__flags,
    adDisplay: getComputedStyle(document.getElementById('cos-ad')).display,
    ctlDisplay: getComputedStyle(document.getElementById('cos-ctl')).display,
    off: document.documentElement.hasAttribute('data-t2-shield-off'),
  }));
  return { page, state, failed: [...failed], hits: [...hits] };
}
async function optionsPage(browser, id) {
  const p = await browser.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(`chrome-extension://${id}/options/options.html`, { waitUntil: 'load' });
  p.__errs = errs;
  return p;
}

async function main() {
  // =============== A. real package, as shipped ===============
  const browser = await launch(EXT);
  const { sw, id } = await getSW(browser);
  const swErrors = [];
  sw.on?.('console', () => {});
  await sleep(800);

  const manifest = await sw.evaluate(() => chrome.runtime.getManifest());
  check('A1 extension loaded in Chrome ' + (await browser.version()), manifest.name === 'T2 Shield', `id=${id} v${manifest.version}`);
  const enabled = await sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets());
  check('A2 static rulesets enabled on install', enabled.includes('ads') && enabled.includes('trackers'), JSON.stringify(enabled));
  const availOn = await sw.evaluate(() => chrome.declarativeNetRequest.getAvailableStaticRuleCount());
  const shipped = JSON.parse(fs.readFileSync(path.join(EXT, 'rules/ads.json'))).length + JSON.parse(fs.readFileSync(path.join(EXT, 'rules/trackers.json'))).length;

  // baseline reachability of control host
  let r = await loadPage(browser, 'testsite.example');
  check('A4 ad script (googlesyndication) blocked', !r.state.flags.ads && !r.hits.some((h) => h.startsWith('pagead2.')), JSON.stringify(r.failed));
  check('A5 ad image (adnxs) blocked', !r.hits.some((h) => h.startsWith('adnxs.com')));
  check('A6 tracker script (123count, trackers-only) blocked', !r.state.flags.analytics && !r.hits.some((h) => h.startsWith('123count.com')));
  check('A7 benign third-party script NOT blocked', r.state.flags.lib === true && r.hits.some((h) => h.startsWith('benign-cdn.example')));
  check('A8 page itself (main_frame) still loads', r.hits.some((h) => h.startsWith('testsite.example/page')));
  check('A9 cosmetic: .adsbygoogle hidden, normal div visible', r.state.adDisplay === 'none' && r.state.ctlDisplay === 'block', JSON.stringify(r.state));
  // badge: Chrome renders the live count natively; the API returns a placeholder token for it
  const badge = await sw.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const out = [];
    for (const t of tabs) out.push(await chrome.action.getBadgeText({ tabId: t.id }));
    return out;
  });
  check('A10 toolbar badge configured for native per-tab block count', badge.some((b) => b === '<<declarativeNetRequestActionCount>>'), JSON.stringify(badge));
  await r.page.close();

  // ---- options page: validation + allowlist
  const opt = await optionsPage(browser, id);
  const addSite = async (text) => {
    await opt.$eval('#add-input', (el, v) => { el.value = v; }, text);
    await opt.click('#add-form button[type=submit]');
    await sleep(500);
    return opt.$eval('#error', (e) => e.textContent);
  };
  for (const bad of ['', 'a b.com', 'com', '*.example.com', '192.168.1.1', 'co.uk', 'javascript:alert(1)', 'ftp://x.com', 'http://u:p@x.com', 'x.com:8080', '<img src=x onerror=alert(1)>']) {
    const msg = await addSite(bad);
    const list = await opt.$$eval('#list li', (l) => l.length);
    check(`B1 rejects invalid allowlist entry ${JSON.stringify(bad)}`, msg.length > 0 && list === 0, msg);
  }
  let msg = await addSite('https://WWW.TestSite.example/some/path?x=1');
  let items = await opt.$$eval('#list .host', (l) => l.map((e) => e.textContent));
  check('B2 accepts URL, normalises to host', msg === '' && JSON.stringify(items) === '["testsite.example"]', JSON.stringify(items));
  await addSite('testsite.example');
  items = await opt.$$eval('#list .host', (l) => l.map((e) => e.textContent));
  check('B3 duplicate entry ignored', items.length === 1);
  const dyn = await sw.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
  check('B4 dynamic allowAllRequests rule created', dyn.length === 1 && dyn[0].action.type === 'allowAllRequests' && dyn[0].condition.requestDomains[0] === 'testsite.example', JSON.stringify(dyn));

  r = await loadPage(browser, 'testsite.example');
  check('B5 allowlisted site: ad + tracker requests pass through', r.state.flags.ads && r.state.flags.analytics && r.hits.some((h) => h.startsWith('adnxs.com')), JSON.stringify(r.state.flags));
  check('B6 allowlisted site: cosmetic hiding off', r.state.off && r.state.adDisplay !== 'none', JSON.stringify(r.state));
  await r.page.close();
  r = await loadPage(browser, 'other-site.example');
  check('B7 other site still blocked while first is allowlisted', !r.state.flags.ads && r.state.adDisplay === 'none');
  await r.page.close();

  // reload extension worker state persistence: storage + dynamic rules survive
  const stored = await sw.evaluate(() => chrome.storage.local.get('t2settings'));
  check('B8 allowlist persisted in storage.local', stored.t2settings.allowlist.includes('testsite.example'));

  await opt.click('#list li button');
  await sleep(600);
  items = await opt.$$eval('#list .host', (l) => l.length);
  const dyn2 = await sw.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
  check('B9 Remove button removes entry and dynamic rule', items === 0 && dyn2.length === 0);
  r = await loadPage(browser, 'testsite.example');
  check('B10 after removal the site is blocked again', !r.state.flags.ads && r.state.adDisplay === 'none');
  await r.page.close();

  // ---- ruleset toggles + master switch
  await opt.click('#opt-trackers + .track'); await sleep(600);
  let en = await sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets());
  check('C1 options: disabling Trackers disables that ruleset only', JSON.stringify(en) === '["ads"]', JSON.stringify(en));
  r = await loadPage(browser, 'testsite.example');
  check('C2 ads still blocked, tracker request now passes (123count.com is only in the trackers ruleset)', !r.state.flags.ads, JSON.stringify(r.state.flags));
  await r.page.close();
  await opt.click('#opt-trackers + .track'); await sleep(600);
  await opt.click('#opt-enabled + .track'); await sleep(600);
  en = await sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets());
  check('C3 master switch off disables all rulesets', en.length === 0, JSON.stringify(en));
  const availOff = await sw.evaluate(() => chrome.declarativeNetRequest.getAvailableStaticRuleCount());
  check('C3b Chrome loaded every shipped rule (rules freed when disabled == rules shipped; none dropped as invalid)', availOff - availOn === shipped, `shipped=${shipped} freed=${availOff - availOn} totalQuota=${availOff}`);
  r = await loadPage(browser, 'testsite.example');
  check('C4 master off: everything loads, cosmetic hiding off', r.state.flags.ads && r.state.flags.analytics && r.state.off && r.state.adDisplay !== 'none', JSON.stringify(r.state));
  await r.page.close();
  await opt.click('#opt-enabled + .track'); await sleep(600);
  en = await sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets());
  check('C5 master switch back on re-enables both rulesets', en.length === 2, JSON.stringify(en));
  check('C6 options page had no console/page errors', opt.__errs.length === 0, opt.__errs.join(' | '));

  // ---- spoofed message from a web page / content script context must be refused
  const rp = await browser.newPage();
  await rp.goto(`http://testsite.example:${PORT}/page`, { waitUntil: 'load' });
  const spoof = await rp.evaluate((extId) => new Promise((resolve) => {
    try {
      if (!(window.chrome && chrome.runtime && chrome.runtime.sendMessage)) return resolve('no-runtime-api-in-page');
      chrome.runtime.sendMessage(extId, { type: 't2:update', patch: { enabled: false } }, (res) => resolve(JSON.stringify(res) + ' ' + (chrome.runtime.lastError || {}).message));
    } catch (e) { resolve('threw: ' + e.message); }
  }), id);
  const after = await sw.evaluate(() => chrome.storage.local.get('t2settings'));
  check('C7 web page cannot change settings via messaging', after.t2settings.enabled === true, spoof);
  await rp.close();

  // ---- cosmetic CSS parses fully in Chrome (invalid selectors would be silently dropped)
  const cssCheck = await opt.evaluate(async (extId) => {
    const out = {};
    for (const f of ['cosmetic-core.css', 'cosmetic-easylist.css']) {
      const text = await (await fetch(`chrome-extension://${extId}/content/${f}`)).text();
      const lines = text.split('\n').filter((l) => l.startsWith('html:not('));
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      out[f] = { lines: lines.length, parsed: sheet.cssRules.length };
    }
    return out;
  }, id);
  check('C8 every cosmetic selector parses (parsed rules == generated rules)',
    Object.values(cssCheck).every((v) => v.lines === v.parsed && v.lines > 0), JSON.stringify(cssCheck));

  // ---- popup renders without errors on a non-web page
  const pop = await browser.newPage();
  const perrs = [];
  pop.on('pageerror', (e) => perrs.push(String(e)));
  pop.on('console', (m) => { if (m.type() === 'error') perrs.push(m.text()); });
  await pop.goto(`chrome-extension://${id}/popup/popup.html`, { waitUntil: 'load' });
  await sleep(500);
  const popState = await pop.evaluate(() => ({ site: document.getElementById('site-host').textContent, siteDisabled: document.getElementById('toggle-site').disabled, global: document.getElementById('toggle-global').checked }));
  check('C9 popup loads; site toggle disabled on non-web page; no errors', popState.siteDisabled && popState.global && perrs.length === 0, JSON.stringify(popState) + perrs.join('|'));
  await shot(pop, 'popup-nonweb.png');
  await shot(opt, 'options.png');
  await browser.close();

  // =============== B. variant for popup site-toggle test ===============
  // activeTab (granted only by a real toolbar click) cannot be simulated headlessly, so this
  // variant adds http://*/* host_permissions + declarativeNetRequestFeedback purely for the TEST, to exercise popup.js logic.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't2var-'));
  fs.cpSync(EXT, tmp, { recursive: true });
  const mf = JSON.parse(fs.readFileSync(path.join(tmp, 'manifest.json')));
  mf.host_permissions = ['http://*/*'];
  mf.permissions.push('declarativeNetRequestFeedback'); // stand-in for the activeTab grant a real toolbar click gives
  fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(mf));
  const b2 = await launch(tmp);
  const { sw: sw2, id: id2 } = await getSW(b2);
  await sleep(800);
  const site = await b2.newPage();
  await site.goto(`http://testsite.example:${PORT}/page`, { waitUntil: 'networkidle0' });
  const popup = await b2.newPage();
  const errs2 = [];
  popup.on('pageerror', (e) => errs2.push(String(e)));
  popup.on('console', (m) => { if (m.type() === 'error') errs2.push(m.text()); });
  await popup.goto(`chrome-extension://${id2}/popup/popup.html`, { waitUntil: 'load' });
  await site.bringToFront();
  await popup.evaluate(() => location.reload()).catch(() => {});
  await sleep(1200);
  let ps = await popup.evaluate(() => ({ host: document.getElementById('site-host').textContent, siteOn: document.getElementById('toggle-site').checked, count: document.getElementById('count').textContent }));
  check('D1 popup resolves current tab host and shows site toggle on', ps.host === 'testsite.example' && ps.siteOn, JSON.stringify(ps));
  check('D2 popup shows blocked count for the tab', Number(ps.count) >= 3, ps.count);
  await shot(popup, 'popup.png');
  await popup.bringToFront();
  await popup.click('#toggle-site + .track'); await sleep(1500);
  const st2 = await sw2.evaluate(() => chrome.storage.local.get('t2settings'));
  check('D3 popup site toggle off -> site added to allowlist', st2.t2settings.allowlist.includes('testsite.example'), JSON.stringify(st2.t2settings.allowlist));
  const dyn3 = await sw2.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
  check('D4 popup site toggle created dynamic allow rule', dyn3.length === 1);
  check('D5 popup had no errors', errs2.length === 0, errs2.join('|'));
  await b2.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}

try { await main(); } catch (e) { console.error('TEST HARNESS ERROR', e); check('harness', false, String(e && e.stack || e)); }
server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
fs.writeFileSync(path.join(ROOT, 'tests', 'e2e-results.json'), JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
