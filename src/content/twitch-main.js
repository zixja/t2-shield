// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Zix | T2 Development
/*
 * T2 Shield - Twitch ad module (page "MAIN" world, twitch.tv frames only, document_start).
 *
 * Twitch stitches its ads into the HLS video stream on the server, so network
 * rules and CSS cannot remove them. This module works on the playlists instead:
 *
 *   1. It wraps the page's Worker constructor. When Twitch starts its video
 *      worker, T2 Shield's own worker code (bundled in this file, never
 *      downloaded) is loaded in front of Twitch's worker script.
 *   2. Inside the worker it wraps fetch(). Media playlists (.m3u8) that Twitch
 *      requests from *.ttvnw.net are checked for stitched-ad markers.
 *   3. During an ad it asks Twitch's public GQL API for a playback token for a
 *      different player type and serves that copy of the stream if it is
 *      ad-free. If no ad-free copy is available it removes the ad segments,
 *      so the player waits (short loading pause) instead of showing the ad.
 *
 * Every hook falls back to Twitch's original behaviour on any error.
 * No data leaves the browser except Twitch's own requests to Twitch.
 * The user's Twitch login token is never read or sent.
 * Developed by Zix - T2 Development
 */
(function () {
  'use strict';

  /* =====================================================================
   * 1) Playlist logic. Self-contained: it is also serialised into the
   *    video worker, so it must not use anything from outside its body.
   * ===================================================================== */
  function t2TwitchCore() {
    'use strict';
    const AD_TITLE_RE = /amazon|stitched/i;
    const AD_MARKER_RE = /stitched-ad|X-TV-TWITCH-AD|twitch-stitched-ad|twitch-ad-quartile|twitch-maf-ad/i;
    const HEADER_RE = /^#(?:EXTM3U|EXT-X-(?:VERSION|TARGETDURATION|MEDIA-SEQUENCE|DISCONTINUITY-SEQUENCE|PLAYLIST-TYPE|INDEPENDENT-SEGMENTS|START|SERVER-CONTROL|PART-INF|ALLOW-CACHE|ENDLIST|TWITCH-LIVE-SEQUENCE|TWITCH-ELAPSED-SECS|TWITCH-TOTAL-SECS|TWITCH-INFO))\b/;
    // Alternative player types used to request an ad-free copy of a stream.
    const BACKUP_PLAYER_TYPES = [
      { playerType: 'embed', platform: 'web' },
      { playerType: 'site', platform: 'android' },
      { playerType: 'autoplay', platform: 'web' },
      { playerType: 'popout', platform: 'web' },
      { playerType: 'picture-by-picture', platform: 'web' },
      { playerType: 'site', platform: 'ios' }
    ];
    const TOKEN_QUERY = 'query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, ' +
      '$isVod: Boolean!, $playerType: String!, $platform: String!) { streamPlaybackAccessToken(channelName: $login, ' +
      'params: {platform: $platform, playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isLive) ' +
      '{ value signature __typename } videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, ' +
      'playerBackend: "mediaplayer", playerType: $playerType}) @include(if: $isVod) { value signature __typename } }';

    function splitLines(text) { return String(text || '').split(/\r?\n/).map((l) => l.trim()); }

    /** Parse an HLS attribute list: KEY=VALUE,KEY="quoted, value" */
    function parseAttributes(s) {
      const out = {};
      const re = /([A-Za-z0-9-]+)=("[^"]*"|[^,]*)/g;
      let m;
      while ((m = re.exec(String(s || ''))) !== null) {
        let v = m[2];
        if (v.length >= 2 && v[0] === '"' && v[v.length - 1] === '"') v = v.slice(1, -1);
        out[m[1].toUpperCase()] = v;
      }
      return out;
    }

    function resolveUrl(u, base) {
      try { return new URL(u, base).href; } catch (e) { return u; }
    }

    function hostOf(url) {
      try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; }
    }

    function isTwitchVideoHost(h) {
      return /(^|\.)ttvnw\.net$/.test(h) || /(^|\.)live-video\.net$/.test(h);
    }

    /** usher.ttvnw.net live master playlist -> channel login, else null. */
    function channelFromUsherUrl(url) {
      try {
        const u = new URL(url);
        if (u.hostname.toLowerCase() !== 'usher.ttvnw.net') return null;
        const m = /^\/api\/(?:v2\/)?channel\/hls\/([a-z0-9_]+)\.m3u8$/i.exec(u.pathname);
        return m ? m[1].toLowerCase() : null;
      } catch (e) { return null; }
    }

    function isUsherLiveUrl(url) { return channelFromUsherUrl(url) !== null; }

    /** A media (variant) playlist served by Twitch's video edge. */
    function isMediaPlaylistUrl(url) {
      try {
        const u = new URL(url);
        const h = u.hostname.toLowerCase();
        return u.protocol === 'https:' && h !== 'usher.ttvnw.net' && isTwitchVideoHost(h) && /\.m3u8$/i.test(u.pathname);
      } catch (e) { return false; }
    }

    /** Master playlist -> [{ uri, bandwidth, width, height, frameRate, codecs, name }] */
    function parseMaster(text, baseUrl) {
      const lines = splitLines(text);
      const names = {};
      const variants = [];
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (l.startsWith('#EXT-X-MEDIA:')) {
          const a = parseAttributes(l.slice(13));
          if (a['GROUP-ID']) names[a['GROUP-ID']] = a.NAME || a['GROUP-ID'];
        } else if (l.startsWith('#EXT-X-STREAM-INF:')) {
          const a = parseAttributes(l.slice(18));
          let j = i + 1;
          while (j < lines.length && (!lines[j] || (lines[j][0] === '#' && !lines[j].startsWith('#EXT-X-STREAM-INF:')))) j++;
          if (j >= lines.length || lines[j][0] === '#') continue;
          const res = /^(\d+)x(\d+)$/.exec(a.RESOLUTION || '');
          variants.push({
            uri: resolveUrl(lines[j], baseUrl),
            bandwidth: parseInt(a.BANDWIDTH, 10) || 0,
            width: res ? parseInt(res[1], 10) : 0,
            height: res ? parseInt(res[2], 10) : 0,
            frameRate: parseFloat(a['FRAME-RATE']) || 0,
            codecs: a.CODECS || '',
            name: names[a.VIDEO] || a.VIDEO || ''
          });
          i = j;
        }
      }
      return variants;
    }

    function isAdDaterange(attrs, line) {
      return /twitch-stitched-ad/i.test(attrs.CLASS || '') || /stitched-ad/i.test(attrs.ID || '') ||
        /X-TV-TWITCH-AD/i.test(line);
    }

    /**
     * Media playlist -> { items, segments, mediaSequence, discontinuitySequence, hasDiscSeqTag, adRanges, text }
     * items keep the original order: header | daterange | prefetch | segment | other
     */
    function parseMedia(text) {
      const lines = splitLines(text);
      const items = [];
      const segments = [];
      const adRanges = [];
      let mediaSequence = 0;
      let discontinuitySequence = 0;
      let hasDiscSeqTag = false;
      let pending = [];
      let map = null;
      let key = null;
      let pdt = null;
      let discCount = 0;
      for (const l of lines) {
        if (!l) continue;
        if (l.startsWith('#EXT-X-MEDIA-SEQUENCE:')) mediaSequence = parseInt(l.slice(22), 10) || 0;
        if (l.startsWith('#EXT-X-DISCONTINUITY-SEQUENCE:')) {
          discontinuitySequence = parseInt(l.slice(30), 10) || 0;
          hasDiscSeqTag = true;
        }
        if (HEADER_RE.test(l)) { items.push({ type: 'header', line: l }); continue; }
        if (l.startsWith('#EXT-X-DATERANGE:')) {
          const attrs = parseAttributes(l.slice(17));
          const ad = isAdDaterange(attrs, l);
          if (ad) {
            const start = Date.parse(attrs['START-DATE'] || '');
            let dur = parseFloat(attrs.DURATION || attrs['PLANNED-DURATION'] || '');
            const end = attrs['END-DATE'] ? Date.parse(attrs['END-DATE']) : NaN;
            if (!(dur >= 0) && end >= start) dur = (end - start) / 1000;
            if (start >= 0) adRanges.push({ start, end: dur >= 0 ? start + dur * 1000 : Infinity, finite: dur >= 0 });
          }
          items.push({ type: 'daterange', line: l, ad });
          continue;
        }
        if (l.startsWith('#EXT-X-TWITCH-PREFETCH:')) {
          items.push({ type: 'prefetch', line: l, uri: l.slice(23) });
          continue;
        }
        if (l[0] === '#') {
          if (l.startsWith('#EXT-X-MAP:')) map = l;
          else if (l.startsWith('#EXT-X-KEY:')) key = l;
          else if (l.startsWith('#EXT-X-PROGRAM-DATE-TIME:')) pdt = Date.parse(l.slice(25));
          else if (l === '#EXT-X-DISCONTINUITY') discCount++;
          pending.push(l);
          continue;
        }
        // URI line closes a segment
        let duration = 0;
        let title = '';
        for (const t of pending) {
          if (t.startsWith('#EXTINF:')) {
            const body = t.slice(8);
            const c = body.indexOf(',');
            duration = parseFloat(c >= 0 ? body.slice(0, c) : body) || 0;
            title = c >= 0 ? body.slice(c + 1) : '';
          }
        }
        const seg = {
          type: 'segment', lines: pending.concat([l]), uri: l, duration, title,
          pdt: pdt === null || isNaN(pdt) ? null : pdt,
          map, key, sequence: mediaSequence + segments.length,
          discontinuity: discontinuitySequence + discCount,
          hasDiscTag: pending.indexOf('#EXT-X-DISCONTINUITY') >= 0,
          ad: false
        };
        items.push(seg);
        segments.push(seg);
        pending = [];
        pdt = null;
      }
      for (const t of pending) items.push({ type: 'other', line: t });
      // decide which segments are ads
      for (const seg of segments) {
        if (AD_TITLE_RE.test(seg.title)) { seg.ad = true; continue; }
        if (seg.pdt !== null) {
          for (const r of adRanges) {
            if (seg.pdt >= r.start && seg.pdt < r.end && (r.finite || !/^live$/i.test(seg.title))) { seg.ad = true; break; }
          }
        }
      }
      return { items, segments, mediaSequence, discontinuitySequence, hasDiscSeqTag, adRanges, text: String(text || '') };
    }

    function asParsed(p) { return typeof p === 'string' ? parseMedia(p) : p; }

    /** True if the media playlist carries a stitched ad anywhere. */
    function hasAds(p) {
      p = asParsed(p);
      return p.segments.some((s) => s.ad) || p.adRanges.length > 0 || AD_MARKER_RE.test(p.text);
    }

    function segmentOutLines(seg, first) {
      let lines = seg.lines;
      if (first) {
        lines = lines.filter((t) => t !== '#EXT-X-DISCONTINUITY');
        const extra = [];
        if (seg.key && lines.indexOf(seg.key) < 0) extra.push(seg.key);
        if (seg.map && lines.indexOf(seg.map) < 0) extra.push(seg.map);
        lines = extra.concat(lines);
      }
      return lines;
    }

    /** The newest non-ad segment, kept so a fully-ad playlist can still be answered safely. */
    function lastGoodSegment(p) {
      p = asParsed(p);
      for (let i = p.segments.length - 1; i >= 0; i--) {
        const s = p.segments[i];
        if (!s.ad) return { sequence: s.sequence, discontinuity: s.discontinuity, lines: segmentOutLines(s, true) };
      }
      return null;
    }

    function headerLines(p, seq, disc) {
      const out = [];
      let wroteDisc = false;
      for (const it of p.items) {
        if (it.type !== 'header') continue;
        if (it.line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
          out.push('#EXT-X-MEDIA-SEQUENCE:' + seq);
          if (!p.hasDiscSeqTag && disc > 0) { out.push('#EXT-X-DISCONTINUITY-SEQUENCE:' + disc); wroteDisc = true; }
        } else if (it.line.startsWith('#EXT-X-DISCONTINUITY-SEQUENCE:')) {
          if (!wroteDisc) out.push('#EXT-X-DISCONTINUITY-SEQUENCE:' + disc);
          wroteDisc = true;
        } else if (it.line.startsWith('#EXT-X-TWITCH-LIVE-SEQUENCE:')) {
          out.push('#EXT-X-TWITCH-LIVE-SEQUENCE:' + seq);
        } else if (it.line !== '#EXT-X-ENDLIST') {
          out.push(it.line);
        }
      }
      if (!out.length || out[0] !== '#EXTM3U') out.unshift('#EXTM3U');
      return out;
    }

    /**
     * Remove stitched-ad segments. Keeps the newest contiguous run of real
     * segments with correct sequence numbers, drops ad DATERANGE tags and
     * prefetch hints. If nothing real is left, answers with `lastGood` (a
     * segment the player already has, so it simply waits) or an empty list.
     * Returns { text, removed, kept, usedLastGood }.
     */
    function stripAds(p, lastGood) {
      p = asParsed(p);
      const segs = p.segments;
      let end = -1;
      for (let i = segs.length - 1; i >= 0; i--) { if (!segs[i].ad) { end = i; break; } }
      let start = end;
      while (start > 0 && !segs[start - 1].ad) start--;
      const ended = p.items.some((it) => it.type === 'header' && it.line === '#EXT-X-ENDLIST');
      if (end < 0) {
        let out;
        if (lastGood && lastGood.lines && lastGood.lines.length) {
          out = headerLines(p, lastGood.sequence, lastGood.discontinuity).concat(lastGood.lines);
        } else {
          out = headerLines(p, p.mediaSequence + segs.length, segs.length ? segs[segs.length - 1].discontinuity : p.discontinuitySequence);
        }
        if (ended) out.push('#EXT-X-ENDLIST');
        return { text: out.join('\n') + '\n', removed: segs.length, kept: 0, usedLastGood: !!(lastGood && lastGood.lines) };
      }
      const keep = new Set(segs.slice(start, end + 1));
      const first = segs[start];
      const out = headerLines(p, first.sequence, first.discontinuity);
      let started = false;
      for (const it of p.items) {
        if (it.type === 'header' || it.type === 'prefetch') continue;
        if (it.type === 'daterange') { if (!it.ad) out.push(it.line); continue; }
        if (it.type === 'other') {
          if (!/^#EXT-X-(?:DISCONTINUITY|MAP|PROGRAM-DATE-TIME|KEY)\b/.test(it.line)) out.push(it.line);
          continue;
        }
        if (!keep.has(it)) continue;
        out.push.apply(out, segmentOutLines(it, !started));
        started = true;
      }
      if (ended) out.push('#EXT-X-ENDLIST');
      return { text: out.join('\n') + '\n', removed: segs.length - keep.size, kept: keep.size, usedLastGood: false };
    }

    /** Pick the backup variant closest to what the player is watching. */
    function pickVariant(variants, want) {
      if (!variants || !variants.length) return null;
      const w = want || {};
      if (w.name) {
        const byName = variants.find((v) => v.name && v.name === w.name);
        if (byName) return byName;
      }
      const h = w.height || 0;
      if (h) {
        const same = variants.filter((v) => v.height === h);
        if (same.length) {
          same.sort((a, b) => Math.abs(a.frameRate - (w.frameRate || 0)) - Math.abs(b.frameRate - (w.frameRate || 0)));
          return same[0];
        }
        const lower = variants.filter((v) => v.height && v.height < h).sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
        if (lower.length) return lower[0];
      }
      return variants.slice().sort((a, b) => (a.height - b.height) || (a.bandwidth - b.bandwidth))[0];
    }

    function tokenRequestBody(login, playerType, platform) {
      return {
        operationName: 'PlaybackAccessToken_Template',
        query: TOKEN_QUERY,
        variables: { isLive: true, login: String(login), isVod: false, vodID: '', playerType, platform }
      };
    }

    function buildBackupMasterUrl(originalMasterUrl, token, signature) {
      const u = new URL(originalMasterUrl);
      u.searchParams.set('token', token);
      u.searchParams.set('sig', signature);
      u.searchParams.set('p', String(1000000 + Math.floor(Math.random() * 8999999)));
      return u.href;
    }

    return {
      BACKUP_PLAYER_TYPES, parseAttributes, parseMaster, parseMedia, hasAds, stripAds, lastGoodSegment,
      pickVariant, tokenRequestBody, buildBackupMasterUrl, channelFromUsherUrl, isUsherLiveUrl,
      isMediaPlaylistUrl, isTwitchVideoHost
    };
  }

  /* =====================================================================
   * 2) Code that runs inside Twitch's video worker. Self-contained too.
   * ===================================================================== */
  function t2TwitchWorker(makeCore, initCfg) {
    'use strict';
    let C;
    let realFetch;
    try {
      C = makeCore();
      realFetch = self.fetch;
      if (typeof realFetch !== 'function') return;
    } catch (e) { return; }
    const GQL = 'https://gql.twitch.tv/gql';
    const FALLBACK_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko'; // Twitch web player's public client id
    const cfg = Object.assign({ enabled: true }, initCfg || {});
    const media = new Map();     // media playlist url -> { channel, variant }
    const channels = new Map();  // login -> stream state
    const lastGood = new Map();  // media playlist url -> last real segment
    const FETCH_ERR = Symbol('t2fetch');

    function post(kind, detail) {
      try { self.postMessage({ __t2shield: kind, detail: detail || {} }); } catch (e) { /* ignore */ }
    }

    // Config updates from the page (settings toggle, client headers). Registered
    // before Twitch's own handlers, so they never see these messages.
    try {
      self.addEventListener('message', (e) => {
        const d = e && e.data;
        if (d && typeof d === 'object' && d.__t2shield === 'cfg') {
          try { e.stopImmediatePropagation(); } catch (x) { /* ignore */ }
          if (d.cfg && typeof d.cfg === 'object') Object.assign(cfg, d.cfg);
        } else if (d && typeof d === 'object' && d.__t2shield === 'master') {
          // the page fetched a master playlist on the main thread; learn its variants
          try { e.stopImmediatePropagation(); } catch (x) { /* ignore */ }
          try { if (typeof d.url === 'string' && typeof d.text === 'string') registerMaster(d.url, d.text); } catch (x) { /* ignore */ }
        }
      });
    } catch (e) { /* ignore */ }

    function urlOf(input) {
      try {
        if (typeof input === 'string') return input;
        if (input && typeof input.url === 'string') return input.url;
        return String(input);
      } catch (e) { return ''; }
    }

    async function getOriginal(input, init) {
      try { return await realFetch.call(self, input, init); } catch (e) { const w = new Error('fetch'); w[FETCH_ERR] = e; throw w; }
    }

    function rebuild(res, text) {
      const headers = new Headers(res.headers);
      headers.delete('content-length');
      headers.delete('content-encoding');
      const out = new Response(text, { status: res.status, statusText: res.statusText, headers });
      try { Object.defineProperty(out, 'url', { value: res.url }); } catch (e) { /* ignore */ }
      return out;
    }

    function prune(map, max) {
      while (map.size > max) map.delete(map.keys().next().value);
    }

    function registerMaster(url, text) {
      const login = C.channelFromUsherUrl(url);
      if (!login) return;
      const variants = C.parseMaster(text, url);
      const prev = channels.get(login);
      channels.set(login, {
        login, masterUrl: url, variants, backups: new Map(), cooldown: new Map(),
        preferred: prev ? prev.preferred : 0, adActive: false
      });
      for (const v of variants) media.set(v.uri, { login, variant: v });
      prune(media, 300);
      prune(channels, 20);
      post('stream', { channel: login, variants: variants.length });
    }

    async function onMaster(url, input, init) {
      const res = await getOriginal(input, init);
      if (!res.ok) return res;
      const text = await res.text();
      try { registerMaster(url, text); } catch (e) { /* keep original */ }
      return rebuild(res, text);
    }

    function gqlHeaders() {
      const h = { 'Client-ID': cfg.clientId || FALLBACK_CLIENT_ID, 'Content-Type': 'text/plain;charset=UTF-8' };
      if (cfg.deviceId) h['X-Device-Id'] = cfg.deviceId;
      if (cfg.clientVersion) h['Client-Version'] = cfg.clientVersion;
      if (cfg.clientSessionId) h['Client-Session-Id'] = cfg.clientSessionId;
      if (cfg.clientIntegrity) h['Client-Integrity'] = cfg.clientIntegrity;
      return h;
    }

    async function backupMaster(ch, type) {
      const key = type.playerType + '/' + type.platform;
      const cached = ch.backups.get(key);
      if (cached && Date.now() - cached.at < 4 * 60 * 1000) return cached;
      const r = await realFetch.call(self, GQL, {
        method: 'POST', headers: gqlHeaders(), credentials: 'omit',
        body: JSON.stringify(C.tokenRequestBody(ch.login, type.playerType, type.platform))
      });
      if (!r.ok) throw new Error('gql ' + r.status);
      const j = await r.json();
      const tok = j && j.data && j.data.streamPlaybackAccessToken;
      if (!tok || typeof tok.value !== 'string' || typeof tok.signature !== 'string') throw new Error('no token');
      const mr = await realFetch.call(self, C.buildBackupMasterUrl(ch.masterUrl, tok.value, tok.signature), { credentials: 'omit' });
      if (!mr.ok) throw new Error('usher ' + mr.status);
      const variants = C.parseMaster(await mr.text(), mr.url || ch.masterUrl);
      if (!variants.length) throw new Error('no variants');
      const entry = { at: Date.now(), variants };
      ch.backups.set(key, entry);
      return entry;
    }

    /** Try a few alternative player types; return ad-free playlist text or null. */
    async function findBackup(ch, variant) {
      const types = C.BACKUP_PLAYER_TYPES;
      const deadline = Date.now() + 5000;
      let tries = 0;
      for (let n = 0; n < types.length && tries < 3 && Date.now() < deadline; n++) {
        const idx = (ch.preferred + n) % types.length;
        const type = types[idx];
        const key = type.playerType + '/' + type.platform;
        if ((ch.cooldown.get(key) || 0) > Date.now()) continue;
        tries++;
        try {
          const b = await backupMaster(ch, type);
          const v = C.pickVariant(b.variants, variant);
          if (!v) throw new Error('no variant');
          const r = await realFetch.call(self, v.uri, { credentials: 'omit' });
          if (!r.ok) throw new Error('media ' + r.status);
          const text = await r.text();
          const parsed = C.parseMedia(text);
          if (!parsed.segments.length) throw new Error('empty');
          if (!C.hasAds(parsed)) {
            ch.preferred = idx;
            return { text, type: key, height: v.height };
          }
          ch.cooldown.set(key, Date.now() + 20000); // this copy has ads too; try others for a while
        } catch (e) {
          ch.backups.delete(key);
          ch.cooldown.set(key, Date.now() + 30000);
        }
      }
      return null;
    }

    async function handleMedia(url, text) {
      const ref = media.get(url);
      const ch = (ref && channels.get(ref.login)) || null;
      const parsed = C.parseMedia(text);
      if (!C.hasAds(parsed)) {
        const good = C.lastGoodSegment(parsed);
        if (good) lastGood.set(url, good);
        prune(lastGood, 50);
        if (ch && ch.adActive) {
          // Hysteresis: stay on the backup copy until the original is clean twice in a row,
          // so a flapping ad marker does not make the player jump between two streams.
          ch.cleanStreak = (ch.cleanStreak || 0) + 1;
          if (ch.cleanStreak < 2 && ch.usingBackup) {
            const again = await findBackup(ch, ref.variant);
            if (again) return again.text;
          }
          ch.adActive = false;
          ch.usingBackup = false;
          ch.cleanStreak = 0;
          post('ad-end', { channel: ch.login });
        }
        return text;
      }
      if (!ch) {
        // stream we could not map to a channel: no backup possible, just remove the ad
        const s = C.stripAds(parsed, lastGood.get(url));
        post('ad-stripped', { channel: '', removed: s.removed, kept: s.kept, waiting: s.kept === 0 });
        return s.text;
      }
      ch.cleanStreak = 0;
      if (!ch.adActive) {
        ch.adActive = true;
        post('ad-start', { channel: ch.login, adSegments: parsed.segments.filter((s) => s.ad).length, segments: parsed.segments.length });
      }
      const backup = await findBackup(ch, ref.variant);
      ch.usingBackup = !!backup;
      if (backup) {
        post('ad-backup', { channel: ch.login, playerType: backup.type, height: backup.height });
        return backup.text;
      }
      const stripped = C.stripAds(parsed, lastGood.get(url));
      post('ad-stripped', { channel: ch.login, removed: stripped.removed, kept: stripped.kept, waiting: stripped.kept === 0 });
      return stripped.text;
    }

    async function onMedia(url, input, init) {
      const res = await getOriginal(input, init);
      if (!res.ok) return res;
      const text = await res.text();
      let out = text;
      try { out = await handleMedia(url, text); } catch (e) { out = text; }
      return rebuild(res, out);
    }

    function guarded(promise, input, init) {
      return promise.catch((e) => {
        if (e && e[FETCH_ERR] !== undefined) throw e[FETCH_ERR]; // real network error: report it as Twitch would see it
        return realFetch.call(self, input, init);                // our bug: fall back to the untouched request
      });
    }

    const wrapped = function fetch(input, init) {
      if (cfg.enabled) {
        try {
          const url = urlOf(input);
          if (C.isUsherLiveUrl(url)) return guarded(onMaster(url, input, init), input, init);
          if (C.isMediaPlaylistUrl(url)) return guarded(onMedia(url, input, init), input, init);
        } catch (e) { /* fall through */ }
      }
      return realFetch.apply(this === undefined ? self : this, arguments);
    };
    try { self.fetch = wrapped; } catch (e) { /* leave fetch alone */ }
    post('ready', {});
  }

  /* ---------- Node / unit tests: export the pure logic and stop ---------- */
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    if (typeof module === 'object' && module && module.exports) {
      module.exports = { core: t2TwitchCore(), t2TwitchCore, t2TwitchWorker };
    }
    return;
  }

  /* =====================================================================
   * 3) Page side (MAIN world): Worker + fetch hooks, settings, notice.
   * ===================================================================== */
  try {
    if (!/(^|\.)twitch\.tv$/i.test(location.hostname)) return;
    const MARK = '__t2ShieldTwitchHooked';
    if (window[MARK]) return;
    Object.defineProperty(window, MARK, { value: true });
  } catch (e) { return; }

  const ATTR = 'data-t2-twitch';           // set by the isolated-world bridge: "on" | "off"
  const STATE_ATTR = 'data-t2-twitch-state';
  const workers = new Set();
  const cfg = { clientId: null, deviceId: null, clientVersion: null, clientSessionId: null, clientIntegrity: null };

  function enabled() {
    try { return document.documentElement.getAttribute(ATTR) !== 'off'; } catch (e) { return true; }
  }

  function readCookie(name) {
    try {
      const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]) : null;
    } catch (e) { return null; }
  }
  cfg.deviceId = readCookie('unique_id');

  function snapshot() { return Object.assign({ enabled: enabled() }, cfg); }

  function broadcast() {
    const msg = { __t2shield: 'cfg', cfg: snapshot() };
    for (const w of workers) { try { w.postMessage(msg); } catch (e) { workers.delete(w); } }
  }

  /* ---- small on-player notice, so a short pause is explained ---- */
  let noticeEl = null;
  let noticeTimer = 0;
  function notice(text, ms) {
    try {
      if (!document.body) return;
      if (!noticeEl) {
        noticeEl = document.createElement('div');
        noticeEl.setAttribute('role', 'status');
        noticeEl.style.cssText = 'position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:2147483647;' +
          'background:#101010;color:#F7F5F4;border:1px solid #9BE32A;border-radius:8px;padding:8px 14px;' +
          'font:600 13px/1.3 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.45);pointer-events:none;';
      }
      noticeEl.textContent = text;
      if (!noticeEl.isConnected) document.body.appendChild(noticeEl);
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => { try { noticeEl.remove(); } catch (e) { /* ignore */ } }, ms || 4000);
    } catch (e) { /* ignore */ }
  }

  function setState(s) {
    try { document.documentElement.setAttribute(STATE_ATTR, s); } catch (e) { /* ignore */ }
  }

  const stats = { adBreaks: 0, backup: 0, stripped: 0 };
  function onWorkerMessage(e) {
    const d = e && e.data;
    if (!d || typeof d !== 'object' || typeof d.__t2shield !== 'string') return;
    try { e.stopImmediatePropagation(); } catch (x) { /* ignore */ }
    const k = d.__t2shield;
    const det = d.detail || {};
    if (k === 'ready') { setState('ready'); return; }
    if (k === 'stream') { setState('watching'); return; }
    if (k === 'ad-start') { stats.adBreaks++; setState('ad'); console.info('[T2 Shield] Twitch ad break detected ' + JSON.stringify(det)); }
    else if (k === 'ad-backup') {
      stats.backup++; setState('ad-backup');
      console.info('[T2 Shield] Twitch ad replaced with backup stream ' + JSON.stringify(det));
      notice('T2 Shield: ad blocked - playing an ad-free copy of the stream' + (det.height ? ' (' + det.height + 'p)' : ''), 5000);
    } else if (k === 'ad-stripped') {
      stats.stripped++; setState('ad-stripped');
      console.info('[T2 Shield] Twitch ad segments removed ' + JSON.stringify(det));
      notice(det.waiting ? 'T2 Shield: ad blocked - the stream resumes when the break ends' : 'T2 Shield: ad segments removed', 5000);
    } else if (k === 'ad-end') { setState('clean'); console.info('[T2 Shield] Twitch ad break over ' + JSON.stringify(det)); }
    try { document.documentElement.setAttribute('data-t2-twitch-stats', JSON.stringify(stats)); } catch (x) { /* ignore */ }
  }

  /* ---- read Twitch's own GQL client headers (never Authorization) ---- */
  const WANT = { 'client-id': 'clientId', 'x-device-id': 'deviceId', 'device-id': 'deviceId', 'client-version': 'clientVersion',
    'client-session-id': 'clientSessionId', 'client-integrity': 'clientIntegrity' };
  function takeHeaders(h) {
    let changed = false;
    const put = (k, v) => {
      const f = WANT[String(k).toLowerCase()];
      if (f && typeof v === 'string' && v && v.length < 4096 && cfg[f] !== v) { cfg[f] = v; changed = true; }
    };
    if (!h) return false;
    if (typeof Headers !== 'undefined' && h instanceof Headers) h.forEach((v, k) => put(k, v));
    else if (Array.isArray(h)) h.forEach((p) => { if (p && p.length === 2) put(p[0], p[1]); });
    else if (typeof h === 'object') Object.keys(h).forEach((k) => put(k, h[k]));
    return changed;
  }
  try {
    const pageFetch = window.fetch;
    if (typeof pageFetch === 'function') {
      const hooked = function fetch(input, init) {
        try {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          if (/^https:\/\/gql\.twitch\.tv\//.test(url)) {
            let ch = takeHeaders(init && init.headers);
            if (input && typeof input === 'object' && input.headers) ch = takeHeaders(input.headers) || ch;
            if (ch) broadcast();
          }
        } catch (e) { /* never break the page */ }
        const p = pageFetch.apply(this, arguments);
        try {
          const url = typeof input === 'string' ? input : (input && input.url) || '';
          if (workers.size && enabled() && /^https:\/\/usher\.ttvnw\.net\/api\/(?:v2\/)?channel\/hls\//.test(url)) {
            p.then((r) => r.clone().text()).then((text) => {
              for (const w of workers) { try { w.postMessage({ __t2shield: 'master', url, text }); } catch (e) { /* ignore */ } }
            }).catch(() => { /* ignore */ });
          }
        } catch (e) { /* ignore */ }
        return p;
      };
      window.fetch = hooked;
    }
  } catch (e) { /* ignore */ }

  /* ---- Worker hook ---- */
  function looksLikePlayerWorker(src) {
    return /amazon-ivs|wasmworker|ivs-worker|mediaplayer/i.test(src);
  }

  function workerSource(scriptURL, options) {
    if (options && options.type === 'module') return null;
    const abs = new URL(String(scriptURL), location.href).href;
    let body;
    if (abs.startsWith('blob:')) {
      const x = new XMLHttpRequest();
      x.open('GET', abs, false); // synchronous: Twitch may revoke the blob right after new Worker()
      x.send();
      if (x.status !== 200 && x.status !== 0) return null;
      body = String(x.responseText || '');
      if (!looksLikePlayerWorker(body)) return null;
    } else {
      const u = new URL(abs);
      if (u.protocol !== 'https:' || !/(^|\.)(twitch\.tv|twitchcdn\.net|ttvnw\.net|jtvnw\.net)$/i.test(u.hostname)) return null;
      if (!looksLikePlayerWorker(u.pathname)) return null;
      body = 'importScripts(' + JSON.stringify(abs) + ');';
    }
    const prelude = '(' + t2TwitchWorker.toString() + ')(' + t2TwitchCore.toString() + ',' + JSON.stringify(snapshot()) + ');\n';
    return URL.createObjectURL(new Blob([prelude, body], { type: 'text/javascript' }));
  }

  try {
    const PageWorker = window.Worker;
    if (typeof PageWorker === 'function') {
      class Worker extends PageWorker {
        constructor(scriptURL, options) {
          let ours = null;
          try { if (enabled()) ours = workerSource(scriptURL, options); } catch (e) { ours = null; }
          if (ours) {
            try { super(ours, options); } catch (e) { URL.revokeObjectURL(ours); ours = null; super(scriptURL, options); }
          } else {
            super(scriptURL, options);
          }
          if (ours) {
            const url = ours;
            setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 30000);
            try {
              this.addEventListener('message', onWorkerMessage);
              workers.add(this);
              setState('hooked');
            } catch (e) { /* ignore */ }
          }
        }
        terminate() {
          workers.delete(this);
          return super.terminate();
        }
      }
      window.Worker = Worker;
    }
  } catch (e) { /* leave Worker untouched */ }

  /* ---- react to the settings toggle without a reload ---- */
  try {
    new MutationObserver(() => broadcast()).observe(document.documentElement, { attributes: true, attributeFilter: [ATTR] });
  } catch (e) { /* ignore */ }
})();
