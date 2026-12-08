// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
// Local stand-in for Twitch used by the Twitch browser tests. It serves a page on
// https://www.twitch.tv/t2mock whose blob Worker behaves like Twitch's video worker
// (importScripts from static.twitchcdn.net, fetches usher + media playlists), plus
// fake usher / playlist / GQL endpoints. Browsers reach it through a local CONNECT
// proxy with a throw-away self-signed certificate. Nothing touches the real Twitch.
// Developed by Zix - T2 Development
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FX = (n) => fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'twitch', n), 'utf8');

function makeCert() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't2twitch-'));
  const key = path.join(dir, 'k.pem'); const crt = path.join(dir, 'c.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '2',
    '-subj', '/CN=t2-test', '-addext', 'subjectAltName=DNS:*.twitch.tv,DNS:twitch.tv,DNS:*.ttvnw.net,DNS:*.playlist.ttvnw.net,DNS:*.twitchcdn.net'],
  { stdio: 'ignore' });
  const out = { key: fs.readFileSync(key), cert: fs.readFileSync(crt) };
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}

const PAGE = `<!doctype html><html><head><title>t2 twitch mock</title></head><body><p>mock player</p><script>
window.__log = []; window.__leaked = [];
const src = "importScripts('https://static.twitchcdn.net/assets/amazon-ivs-wasmworker.min-t2test.js')";
const u = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
const w = new Worker(u);
URL.revokeObjectURL(u); // Twitch-style: revoked right after construction
w.onmessage = (e) => { if (e.data && e.data.__t2shield) window.__leaked.push(e.data); else window.__log.push(e.data); };
window.__workerName = Worker.name;
fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-ID': 'mock-page-client', 'X-Device-Id': 'mock-device', 'Authorization': 'OAuth secret-user-token' }, body: '[]' })
  .then(() => setTimeout(() => w.postMessage({ cmd: 'go' }), 300));
</script></body></html>`;

const WORKER = `
self.onmessage = async (e) => {
  if (e.data && e.data.__t2shield) { postMessage({ kind: 'leak', data: e.data }); return; }
  if (!e.data || e.data.cmd !== 'go') return;
  try {
    const m = await (await fetch('https://usher.ttvnw.net/api/channel/hls/t2mock.m3u8?allow_source=true&sig=a&token=b')).text();
    const url = m.split('\\n').find((l) => l.includes('MAIN-720'));
    const r = await fetch(url);
    postMessage({ kind: 'media', status: r.status, text: await r.text() });
  } catch (err) { postMessage({ kind: 'error', message: String(err) }); }
};`;

export async function startTwitchMock() {
  const hits = [];
  const gqlHeaders = [];
  const { key, cert } = makeCert();
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
  const srv = https.createServer({ key, cert }, (req, res) => {
    const host = (req.headers.host || '').split(':')[0];
    const url = req.url;
    hits.push(host + url.split('?')[0] + (req.method !== 'GET' ? ' ' + req.method : ''));
    const send = (code, type, body, extra = {}) => { res.writeHead(code, { 'content-type': type, ...cors, ...extra }); res.end(body); };
    if (req.method === 'OPTIONS') return send(204, 'text/plain', '');
    if (host === 'www.twitch.tv' && url.startsWith('/t2mock')) return send(200, 'text/html', PAGE);
    if (host === 'static.twitchcdn.net') return send(200, 'application/javascript', WORKER);
    if (host === 'usher.ttvnw.net') return send(200, 'application/vnd.apple.mpegurl', url.includes('token=b') ? FX('master.m3u8') : FX('backup-master.m3u8'));
    if (host === 'use21.playlist.ttvnw.net' && url.includes('MAIN-720')) return send(200, 'application/vnd.apple.mpegurl', FX('ad-start.m3u8'));
    if (host === 'use21.playlist.ttvnw.net' && url.includes('BACKUP-480')) return send(200, 'application/vnd.apple.mpegurl', FX('live.m3u8'));
    if (host === 'gql.twitch.tv') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const isToken = body.includes('PlaybackAccessToken');
        gqlHeaders.push({ token: isToken, clientId: req.headers['client-id'] || null, deviceId: req.headers['x-device-id'] || null, auth: req.headers.authorization || null });
        send(200, 'application/json', isToken ? JSON.stringify({ data: { streamPlaybackAccessToken: { value: '{"player_type":"embed"}', signature: 'mocksig' } } }) : '[]');
      });
      return;
    }
    return send(404, 'text/plain', 'nope');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const httpsPort = srv.address().port;
  // CONNECT proxy: every host:443 -> the mock HTTPS server
  const proxy = http.createServer((req, res) => { res.writeHead(502); res.end(); });
  proxy.on('connect', (req, sock, head) => {
    const up = net.connect(httpsPort, '127.0.0.1', () => { sock.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head && head.length) up.write(head); up.pipe(sock); sock.pipe(up); });
    up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy());
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  return {
    proxyPort: proxy.address().port, hits, gqlHeaders, liveText: FX('live.m3u8'), adText: FX('ad-start.m3u8'),
    close() { srv.close(); proxy.close(); }
  };
}
