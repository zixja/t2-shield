// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
// T2 Shield Twitch module in real headless Chrome against a local Twitch stand-in
// (tests/twitch-mock.mjs). Checks the MAIN-world Worker/fetch hooks end to end.
// Usage: node tests/twitch-e2e.mjs      (expects ./packages/chromium to be built)
// Developed by Zix - T2 Development
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { startTwitchMock } from './twitch-mock.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.join(ROOT, 'packages', 'chromium');
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function check(name, cond, detail = '') { results.push({ name, ok: !!cond }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -> ' + detail : ''}`); }

const mock = await startTwitchMock();
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, pipe: true, enableExtensions: [EXT],
  args: ['--no-sandbox', `--proxy-server=127.0.0.1:${mock.proxyPort}`, '--ignore-certificate-errors', '--proxy-bypass-list=<-loopback>'],
});
async function run(label) {
  mock.hits.length = 0; mock.gqlHeaders.length = 0;
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('https://www.twitch.tv/t2mock', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__log.some((m) => m.kind === 'media' || m.kind === 'error'), { timeout: 15000 }).catch(() => {});
  await sleep(300);
  const st = await page.evaluate(() => ({ log: window.__log, leaked: window.__leaked, name: window.__workerName,
    attr: document.documentElement.getAttribute('data-t2-twitch'), state: document.documentElement.getAttribute('data-t2-twitch-state') }));
  await page.close();
  return { ...st, errs, hits: [...mock.hits], gql: [...mock.gqlHeaders] };
}
try {
  await sleep(1500);
  let r = await run('on');
  const media = r.log.find((m) => m.kind === 'media');
  check('T1 Worker hook active on twitch.tv (bridge says on, worker hooked)', r.attr === 'on' && r.state === 'ad-backup', JSON.stringify({ attr: r.attr, state: r.state }));
  check('T2 stitched-ad playlist replaced with the ad-free backup playlist inside the worker', media && media.status === 200 && media.text === mock.liveText, media ? media.text.slice(0, 120) : JSON.stringify(r.log));
  const tok = r.gql.find((g) => g.token);
  check('T3 backup token fetched from GQL with the page\'s own Client-ID / device id', tok && tok.clientId === 'mock-page-client' && tok.deviceId === 'mock-device', JSON.stringify(r.gql));
  check('T4 the user\'s Authorization token is never sent by T2 Shield', tok && tok.auth === null);
  check('T5 backup usher + backup media playlist requested', r.hits.some((h) => h.includes('BACKUP-480')) && r.hits.filter((h) => h.startsWith('usher.ttvnw.net')).length >= 2, JSON.stringify(r.hits));
  check('T6 T2 Shield messages never reach Twitch\'s own worker/page handlers', r.leaked.length === 0 && !r.log.some((m) => m.kind === 'leak'), JSON.stringify(r.leaked.concat(r.log.filter((m) => m.kind === 'leak'))));
  check('T7 Worker constructor still named "Worker"; no page errors', r.name === 'Worker' && r.errs.length === 0, r.name + ' ' + r.errs.join('|'));

  // switch "Block Twitch ads" off in the options page
  const opt = await browser.newPage();
  const extId = (await browser.targets()).map((t) => t.url()).find((u) => u.startsWith('chrome-extension://')).split('/')[2];
  await opt.goto(`chrome-extension://${extId}/options/options.html`, { waitUntil: 'load' });
  await sleep(500);
  const before = await opt.$eval('#opt-twitch', (e) => e.checked);
  await opt.click('#opt-twitch'); await sleep(800);
  const stored = await opt.evaluate(() => chrome.storage.local.get('t2settings'));
  check('T8 options: "Block Twitch ads" on by default, switch saves twitch:false', before === true && stored.t2settings.twitch === false, JSON.stringify(stored.t2settings));
  r = await run('off');
  const m2 = r.log.find((m) => m.kind === 'media');
  check('T9 switched off: playlist untouched (ad left in), no GQL token request', r.attr === 'off' && m2 && m2.text === mock.adText && !r.gql.some((g) => g.token), JSON.stringify({ attr: r.attr, state: r.state }));
  await opt.click('#opt-twitch'); await sleep(800);
  await opt.close();
  r = await run('on-again');
  check('T10 switched back on: ad blocked again', (r.log.find((m) => m.kind === 'media') || {}).text === mock.liveText);
} catch (e) { console.error('HARNESS ERROR', e); check('harness', false, String(e && e.stack || e)); }
await browser.close();
mock.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} Twitch browser checks passed`);
process.exit(failed.length ? 1 : 0);
