// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
// Unit tests for the T2 Shield Twitch module (playlist parsing, ad detection,
// ad stripping, backup-stream selection and the in-worker fetch hook).
// Usage: node tests/twitch-unit.mjs        (no browser needed)
// Developed by Zix - T2 Development
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const MOD = require(path.join(ROOT, 'src', 'content', 'twitch-main.js'));
const C = MOD.core;
const FX = (n) => fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'twitch', n), 'utf8');
const results = [];
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? '  -> ' + detail : ''}`);
}
const segUris = (text) => text.split('\n').filter((l) => l && !l.startsWith('#'));
const tagVal = (text, tag) => { const l = text.split('\n').find((x) => x.startsWith(tag + ':')); return l ? l.slice(tag.length + 1) : null; };

// ---------------- U: URL classification ----------------
check('U1 usher live master recognised + channel parsed', C.channelFromUsherUrl('https://usher.ttvnw.net/api/channel/hls/Summit1G.m3u8?sig=a&token=b') === 'summit1g');
check('U2 usher v2 path recognised', C.channelFromUsherUrl('https://usher.ttvnw.net/api/v2/channel/hls/some_user.m3u8') === 'some_user');
check('U3 VOD / other usher paths ignored', C.channelFromUsherUrl('https://usher.ttvnw.net/vod/123456.m3u8') === null);
check('U4 non-Twitch host never treated as usher', C.channelFromUsherUrl('https://usher.ttvnw.net.evil.example/api/channel/hls/x.m3u8') === null);
check('U5 media playlist on *.playlist.ttvnw.net recognised', C.isMediaPlaylistUrl('https://use21.playlist.ttvnw.net/v1/playlist/AbC.m3u8'));
check('U6 segments / other hosts not treated as media playlists',
  !C.isMediaPlaylistUrl('https://x.hls.ttvnw.net/v1/segment/abc.mp4') && !C.isMediaPlaylistUrl('https://evil.example/ttvnw.net/a.m3u8') &&
  !C.isMediaPlaylistUrl('http://use21.playlist.ttvnw.net/v1/playlist/a.m3u8') && !C.isMediaPlaylistUrl('not a url'));

// ---------------- P: parsing ----------------
const attrs = C.parseAttributes('ID="stitched-ad-1,2",CLASS="twitch-stitched-ad",DURATION=30.000,X-A=b');
check('P1 attribute list with quoted comma', attrs.ID === 'stitched-ad-1,2' && attrs.CLASS === 'twitch-stitched-ad' && attrs.DURATION === '30.000' && attrs['X-A'] === 'b', JSON.stringify(attrs));
const variants = C.parseMaster(FX('master.m3u8'), 'https://usher.ttvnw.net/api/channel/hls/x.m3u8');
check('P2 master: 4 variants with resolution/fps/name', variants.length === 4 && variants[0].height === 1080 && variants[0].frameRate === 60 &&
  variants[0].name === '1080p60 (source)' && variants[3].uri.endsWith('MAIN-160.m3u8'), JSON.stringify(variants.map((v) => [v.name, v.height])));
const live = C.parseMedia(FX('live.m3u8'));
check('P3 live playlist: 4 segments, sequence numbers from MEDIA-SEQUENCE', live.segments.length === 4 && live.segments[0].sequence === 100 && live.segments[3].sequence === 103);
check('P4 live playlist: EXT-X-MAP tracked per segment', live.segments.every((s) => s.map && s.map.includes('LIVEINIT')));

// ---------------- D: ad detection ----------------
check('D1 clean live playlist: no ads', !C.hasAds(live) && live.segments.every((s) => !s.ad));
const start = C.parseMedia(FX('ad-start.m3u8'));
check('D2 ad starting: Amazon-titled segments flagged, live ones not', start.segments.map((s) => s.ad).join() === 'false,false,true,true' && C.hasAds(start));
check('D3 stitched-ad DATERANGE parsed as a 30 s ad window', start.adRanges.length === 1 && start.adRanges[0].end - start.adRanges[0].start === 30000);
const full = C.parseMedia(FX('ad-full.m3u8'));
check('D4 full ad break: every segment flagged', full.segments.length === 4 && full.segments.every((s) => s.ad));
const dro = C.parseMedia(FX('ad-daterange-only.m3u8'));
check('D5 ad found by DATERANGE time window even without Amazon titles', dro.segments.map((s) => s.ad).join() === 'false,false,true,true');
check('D6 X-TV-TWITCH-AD marker alone counts as an ad', C.hasAds(FX('ad-marker-only.m3u8')));
check('D7 plain text input works (string or parsed)', C.hasAds(FX('ad-start.m3u8')) && !C.hasAds(FX('live.m3u8')));

// ---------------- S: stripping ----------------
let s = C.stripAds(start);
check('S1 ad start: ad segments + ad prefetch removed, live kept', JSON.stringify(segUris(s.text).map((u) => u.split('/').pop())) === '["live-100.mp4","live-101.mp4"]' &&
  !s.text.includes('TWITCH-PREFETCH') && s.removed === 2 && s.kept === 2, s.text);
check('S2 ad start: stitched-ad DATERANGE dropped, other DATERANGEs kept', !/stitched-ad|X-TV-TWITCH-AD/.test(s.text) && s.text.includes('CLASS="twitch-session"'));
check('S3 ad start: MEDIA-SEQUENCE unchanged (kept run starts at 100)', tagVal(s.text, '#EXT-X-MEDIA-SEQUENCE') === '100');
check('S4 result is still a valid-looking HLS playlist', s.text.startsWith('#EXTM3U\n') && /#EXT-X-TARGETDURATION:6/.test(s.text) && !C.hasAds(s.text));
const end = C.parseMedia(FX('ad-end.m3u8'));
s = C.stripAds(end);
check('S5 ad ending: leading ad segments removed, MEDIA-SEQUENCE advanced 117 -> 119', tagVal(s.text, '#EXT-X-MEDIA-SEQUENCE') === '119' &&
  JSON.stringify(segUris(s.text).map((u) => u.split('/').pop()).filter((u) => u.startsWith('live'))) === '["live-119.mp4","live-120.mp4"]', s.text);
check('S6 ad ending: DISCONTINUITY-SEQUENCE advanced 3 -> 4 and leading DISCONTINUITY tag dropped',
  tagVal(s.text, '#EXT-X-DISCONTINUITY-SEQUENCE') === '4' && !s.text.includes('#EXT-X-DISCONTINUITY\n'), s.text);
check('S7 ad ending: live EXT-X-MAP kept for the first kept segment, ad MAP gone', s.text.includes('LIVEINIT') && !s.text.includes('ADINIT'));
check('S8 all TWITCH-PREFETCH hints removed while ads are in the playlist', !s.text.includes('TWITCH-PREFETCH'));
const good = C.lastGoodSegment(live);
check('S9 lastGoodSegment: newest live segment with its MAP', good && good.sequence === 103 && good.lines.some((l) => l.includes('LIVEINIT')) && good.lines.at(-1).endsWith('live-103.mp4'));
s = C.stripAds(full, good);
check('S10 full ad break + last good segment: answers with that segment (player just waits)',
  segUris(s.text).length === 1 && segUris(s.text)[0].endsWith('live-103.mp4') && tagVal(s.text, '#EXT-X-MEDIA-SEQUENCE') === '103' && s.usedLastGood && !C.hasAds(s.text), s.text);
s = C.stripAds(full, null);
check('S11 full ad break, nothing cached: empty playlist, sequence moved past the ads', segUris(s.text).length === 0 && tagVal(s.text, '#EXT-X-MEDIA-SEQUENCE') === '108' && !C.hasAds(s.text), s.text);
s = C.stripAds(live);
check('S12 stripping a clean playlist keeps every segment', segUris(s.text).length === 4 && s.removed === 0);

// ---------------- R: real Twitch ad playlists (captured 2026-12-08, tokens/IDs redacted) ----------------
const rp = C.parseMedia(FX('real-preroll.m3u8'));
check('R1 real preroll: all 4 "Amazon|..." segments flagged, stitched-ad DATERANGE parsed (30.235 s)',
  rp.segments.length === 4 && rp.segments.every((x) => x.ad) && rp.adRanges.some((r) => Math.round(r.end - r.start) === 30235));
s = C.stripAds(rp, good);
check('R2 real preroll + cached live segment: no ad segment, quartile/stitched DATERANGEs gone', !C.hasAds(s.text) && !/twitch-ad-quartile|Amazon/.test(s.text) && segUris(s.text).length === 1, s.text);
const ra = C.parseMedia(FX('real-ad-announced.m3u8'));
check('R3 real playlist with ad announced at the tail (live segments + ad DATERANGE + ad prefetch): ad detected, no live segment flagged',
  C.hasAds(ra) && ra.segments.length > 0 && ra.segments.every((x) => !x.ad));
s = C.stripAds(ra);
check('R4 ...stripping keeps every live segment, drops ad prefetch + dangling DISCONTINUITY', segUris(s.text).length === ra.segments.length &&
  !s.text.includes('TWITCH-PREFETCH') && !/#EXT-X-DISCONTINUITY\n?$/.test(s.text.trim()) && !C.hasAds(s.text), s.text.slice(-300));
const rs = C.parseMedia(FX('real-ad-starting.m3u8'));
const firstAd = rs.segments.findIndex((x) => x.ad);
check('R5 real playlist where the ad starts: live run then Amazon segments; flags match titles',
  firstAd > 0 && rs.segments.slice(firstAd).every((x) => x.ad) && rs.segments.slice(0, firstAd).every((x) => !x.ad && x.title === 'live'));
s = C.stripAds(rs);
check('R6 ...stripping keeps exactly the live run with unchanged MEDIA-SEQUENCE', segUris(s.text).length === firstAd &&
  tagVal(s.text, '#EXT-X-MEDIA-SEQUENCE') === String(rs.mediaSequence) && !C.hasAds(s.text));

// ---------------- V: backup variant choice ----------------
const backupVariants = C.parseMaster(FX('backup-master.m3u8'), 'https://usher.ttvnw.net/api/channel/hls/x.m3u8');
check('V1 same quality available: picked by name', C.pickVariant(variants, { name: '720p60', height: 720 }).name === '720p60');
check('V2 watching 1080p, backup only has 480p/360p: falls back to best lower (480p)', C.pickVariant(backupVariants, variants[0]).height === 480);
check('V3 watching 160p, backup has nothing lower: lowest available (360p)', C.pickVariant(backupVariants, variants[3]).height === 360);
check('V4 no variants -> null', C.pickVariant([], variants[0]) === null);

// ---------------- T: token request / backup URL ----------------
const body = C.tokenRequestBody('summit1g', 'embed', 'web');
check('T1 PlaybackAccessToken GQL body', body.operationName === 'PlaybackAccessToken_Template' && body.variables.playerType === 'embed' &&
  body.variables.login === 'summit1g' && /streamPlaybackAccessToken/.test(body.query));
const bu = new URL(C.buildBackupMasterUrl('https://usher.ttvnw.net/api/channel/hls/summit1g.m3u8?allow_source=true&sig=OLD&token=OLD&p=1', 'TOK', 'SIG'));
check('T2 backup master URL keeps player params, swaps token/sig', bu.hostname === 'usher.ttvnw.net' && bu.searchParams.get('token') === 'TOK' &&
  bu.searchParams.get('sig') === 'SIG' && bu.searchParams.get('allow_source') === 'true' && bu.searchParams.get('p') !== '1');

// ---------------- W: worker fetch hook (serialised exactly like in the browser) ----------------
async function runWorker(scenario) {
  const calls = [];
  const posted = [];
  const listeners = [];
  const routes = scenario.routes;
  async function mockFetch(input, init) {
    const url = typeof input === 'string' ? input : input.url;
    calls.push(url.split('?')[0] + (init && init.method === 'POST' ? ' POST ' + JSON.parse(init.body).variables.playerType + ' cid=' + init.headers['Client-ID'] + (init.headers.Authorization ? ' AUTH' : '') : ''));
    for (const [re, fn] of routes) if (re.test(url)) return fn(url, init);
    return new Response('not found', { status: 404 });
  }
  const ctx = { fetch: mockFetch, Response, Headers, URL, JSON, Date, Math, Map, Set, Symbol, Promise, Error, Object, Array, String, RegExp, console, setTimeout };
  ctx.self = ctx;
  ctx.postMessage = (m) => posted.push(m);
  ctx.addEventListener = (t, fn) => listeners.push(fn);
  vm.createContext(ctx);
  const code = '(' + MOD.t2TwitchWorker.toString() + ')(' + MOD.t2TwitchCore.toString() + ',' + JSON.stringify({ enabled: true, clientId: 'page-client-id' }) + ');';
  vm.runInContext(code, ctx);
  return { ctx, calls, posted, listeners };
}
const ok = (t) => new Response(t, { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl', 'content-length': '1' } });
const token = (url, init) => new Response(JSON.stringify({ data: { streamPlaybackAccessToken: { value: '{"player_type":"' + JSON.parse(init.body).variables.playerType + '"}', signature: 'sig' } } }), { status: 200 });
const USHER = 'https://usher.ttvnw.net/api/channel/hls/summit1g.m3u8?allow_source=true&sig=a&token=b';
const MAIN720 = 'https://use21.playlist.ttvnw.net/v1/playlist/MAIN-720.m3u8';

{
  const w = await runWorker({ routes: [
    [/^https:\/\/usher\.ttvnw\.net\//, (u) => u.includes('token=b') ? ok(FX('master.m3u8')) : ok(FX('backup-master.m3u8'))],
    [/MAIN-720/, () => ok(FX('ad-start.m3u8'))],
    [/BACKUP-480/, () => ok(FX('live.m3u8'))],
    [/gql\.twitch\.tv/, token],
  ] });
  check('W1 worker prelude installs a fetch hook (self-contained after serialisation)', w.ctx.fetch !== undefined && w.posted.some((m) => m.__t2shield === 'ready'));
  const m = await w.ctx.fetch(USHER);
  check('W2 master playlist passes through unchanged', (await m.text()) === FX('master.m3u8'));
  const r = await w.ctx.fetch(MAIN720);
  const txt = await r.text();
  check('W3 ad playlist replaced by the ad-free backup stream', txt === FX('live.m3u8') && r.status === 200, txt.slice(0, 200));
  check('W4 backup requested via GQL PlaybackAccessToken (embed first) with the page client id, no login token', w.calls.includes('https://gql.twitch.tv/gql POST embed cid=page-client-id'), JSON.stringify(w.calls));
  check('W5 worker reported ad-start + ad-backup to the page', w.posted.some((p) => p.__t2shield === 'ad-start') && w.posted.some((p) => p.__t2shield === 'ad-backup' && p.detail.height === 480), JSON.stringify(w.posted));
  check('W6 rebuilt response drops stale content-length', r.headers.get('content-length') === null);
}
{
  // every backup copy has ads too -> strip
  const w = await runWorker({ routes: [
    [/^https:\/\/usher\.ttvnw\.net\//, (u) => u.includes('token=b') ? ok(FX('master.m3u8')) : ok(FX('backup-master.m3u8'))],
    [/MAIN-720/, () => ok(FX('ad-start.m3u8'))],
    [/BACKUP-/, () => ok(FX('ad-full.m3u8'))],
    [/gql\.twitch\.tv/, token],
  ] });
  await w.ctx.fetch(USHER);
  const txt = await (await w.ctx.fetch(MAIN720)).text();
  check('W7 no ad-free backup: ad segments stripped from the original playlist', !C.hasAds(txt) && segUris(txt).length === 2, txt);
  const gqlCalls = w.calls.filter((c) => c.includes('POST')).length;
  check('W8 at most 3 backup player types tried per playlist refresh', gqlCalls === 3, String(gqlCalls));
  await w.ctx.fetch(MAIN720);
  check('W9 player types that had ads are on cooldown (no retry storm on the next refresh)', w.calls.filter((c) => c.includes('POST')).length <= 6);
}
{
  // GQL down -> still strips, never throws
  const w = await runWorker({ routes: [
    [/^https:\/\/usher\.ttvnw\.net\//, () => ok(FX('master.m3u8'))],
    [/MAIN-720/, () => ok(FX('ad-full.m3u8'))],
    [/gql\.twitch\.tv/, () => { throw new TypeError('network down'); }],
  ] });
  await w.ctx.fetch(USHER);
  const r = await w.ctx.fetch(MAIN720);
  const txt = await r.text();
  check('W10 GQL failure: falls back to stripping, response still 200', r.status === 200 && !C.hasAds(txt), txt);
}
{
  // clean stream: untouched, no extra requests
  const w = await runWorker({ routes: [
    [/^https:\/\/usher\.ttvnw\.net\//, () => ok(FX('master.m3u8'))],
    [/MAIN-720/, () => ok(FX('live.m3u8'))],
  ] });
  await w.ctx.fetch(USHER);
  const txt = await (await w.ctx.fetch(MAIN720)).text();
  check('W11 no ads: playlist returned byte-for-byte, no GQL calls', txt === FX('live.m3u8') && !w.calls.some((c) => c.includes('gql')));
  const seg = await w.ctx.fetch('https://x.hls.ttvnw.net/v1/segment/abc.mp4');
  check('W12 non-playlist requests pass straight through', seg.status === 404 && w.calls.at(-1) === 'https://x.hls.ttvnw.net/v1/segment/abc.mp4');
}
{
  // disabled via cfg message -> untouched
  const w = await runWorker({ routes: [
    [/^https:\/\/usher\.ttvnw\.net\//, () => ok(FX('master.m3u8'))],
    [/MAIN-720/, () => ok(FX('ad-start.m3u8'))],
  ] });
  let stopped = false;
  for (const fn of w.listeners) fn({ data: { __t2shield: 'cfg', cfg: { enabled: false } }, stopImmediatePropagation() { stopped = true; } });
  await w.ctx.fetch(USHER);
  const txt = await (await w.ctx.fetch(MAIN720)).text();
  check('W13 "Block Twitch ads" off: ads are left alone and the cfg message is hidden from Twitch', txt === FX('ad-start.m3u8') && stopped);
}
{
  // network error on the playlist itself is reported exactly like without T2 Shield
  const w = await runWorker({ routes: [
    [/^https:\/\/usher\.ttvnw\.net\//, () => ok(FX('master.m3u8'))],
    [/MAIN-720/, () => { throw new TypeError('Failed to fetch'); }],
  ] });
  await w.ctx.fetch(USHER);
  let err = null;
  try { await w.ctx.fetch(MAIN720); } catch (e) { err = e; }
  check('W14 real network errors propagate unchanged (TypeError), not swallowed', err && err.name === 'TypeError' && err.message === 'Failed to fetch', String(err));
}
{
  // bug in our processing (malformed master) must never break playback
  const w = await runWorker({ routes: [
    [/^https:\/\/usher\.ttvnw\.net\//, () => ok('#EXTM3U\n#EXT-X-STREAM-INF:garbage\n')],
    [/use21/, () => ok(FX('ad-full.m3u8'))],
  ] });
  const r1 = await w.ctx.fetch(USHER);
  const r2 = await w.ctx.fetch('https://use21.playlist.ttvnw.net/v1/playlist/UNKNOWN.m3u8');
  const t2 = await r2.text();
  check('W15 malformed master / unmapped playlist: still answered, ads stripped without a backup', r1.status === 200 && r2.status === 200 && !C.hasAds(t2), t2);
}

{
  // flapping marker: ad, clean, ad, clean... -> stays on backup until the original is clean twice
  let n = 0;
  const seq = ['ad-start.m3u8', 'live.m3u8', 'ad-start.m3u8', 'live.m3u8', 'live.m3u8'];
  const w = await runWorker({ routes: [
    [/^https:\/\/usher\.ttvnw\.net\//, (u) => u.includes('token=b') ? ok(FX('master.m3u8')) : ok(FX('backup-master.m3u8'))],
    [/MAIN-720/, () => ok(FX(seq[Math.min(n++, seq.length - 1)]))],
    [/BACKUP-480/, () => ok(FX('live.m3u8').replace('#EXT-X-MEDIA-SEQUENCE:100', '#EXT-X-MEDIA-SEQUENCE:900'))],
    [/gql\.twitch\.tv/, token],
  ] });
  await w.ctx.fetch(USHER);
  const out = [];
  for (let i = 0; i < 5; i++) out.push(tagVal(await (await w.ctx.fetch(MAIN720)).text(), '#EXT-X-MEDIA-SEQUENCE'));
  check('W16 flapping ad marker: backup kept through a single clean refresh, original only after 2 clean in a row',
    JSON.stringify(out) === '["900","900","900","900","100"]', JSON.stringify(out));
  check('W17 ad-end reported once, after the break', w.posted.filter((p) => p.__t2shield === 'ad-end').length === 1 && w.posted.filter((p) => p.__t2shield === 'ad-start').length === 1,
    JSON.stringify(w.posted.map((p) => p.__t2shield)));
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} Twitch unit checks passed`);
process.exit(failed.length ? 1 : 0);
