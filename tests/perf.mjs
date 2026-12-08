// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
// Indicative page-load cost of T2 Shield's cosmetic CSS (local page, headless Chrome).
// Developed by Zix - T2 Development
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const body = '<!doctype html><html><body>' + Array.from({ length: 3000 }, (_, i) => `<div class="c${i % 50}" id="n${i}"><p>row ${i}</p></div>`).join('') + '</body></html>';
const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(body); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
async function run(ext) {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, pipe: true, args: ['--no-sandbox'], ...(ext ? { enableExtensions: [path.join(ROOT, 'packages/chromium')] } : {}) });
  await new Promise((r) => setTimeout(r, 1500));
  const times = [];
  for (let i = 0; i < 8; i++) {
    const p = await b.newPage();
    await p.goto(url, { waitUntil: 'load' });
    times.push(await p.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return n.loadEventEnd - n.startTime; }));
    await p.close();
  }
  await b.close();
  times.shift();
  return times.reduce((a, c) => a + c, 0) / times.length;
}
const without = await run(false), withExt = await run(true);
console.log(`avg load (3000-element local page): without=${without.toFixed(1)}ms  with T2 Shield=${withExt.toFixed(1)}ms  delta=${(withExt - without).toFixed(1)}ms`);
server.close();
