// An audio file taken from a link: AudioUrl.address() / parse() check the address, AudioUrl.download() fetches it into a File.
// Failures are thrown as errors with a `code`: bad, insecure, cloud, blocked, offline, status (and `status`), page, big, cancelled.
// The server has to allow the download from another site (CORS): a browser cannot tell that apart from a network error.
'use strict';

(() => {
  const MAX_BYTES = 200 * 1024 * 1024;
  // extension -> MIME type, the types the player opens
  const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', webm: 'audio/webm', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime' };
  // MIME type -> extension, for a link whose name has none
  const EXTENSIONS = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/ogg': 'ogg', 'application/ogg': 'ogg', 'audio/opus': 'opus', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/webm': 'webm', 'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov' };

  // Cloud drives whose links never let another site read the file: told apart, to say what to do instead.
  const CLOUDS = /^(drive|docs|drive\.usercontent)\.google\.com$|^(onedrive\.live\.com|1drv\.ms)$|\.sharepoint\.com$|(^|\.)icloud\.com$/;

  const fail = (code, more) => Object.assign(new Error(code), { code }, more);

  // A web address as typed (the scheme may be left out): what a song keeps, downloadable or not.
  function address(text) {
    let url;
    try {
      const s = String(text ?? '').trim();
      url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    } catch { throw fail('bad'); }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw fail('bad');
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') throw fail('bad');
    return url.href;
  }

  // The address as it is fetched. https only (http too on a page that is itself on http, else the browser blocks it).
  // A GitHub file page becomes the file itself.
  function parse(text, pageProtocol = globalThis.location?.protocol) {
    const url = new URL(address(text));
    if (url.protocol === 'http:' && pageProtocol !== 'http:') throw fail('insecure');
    if (CLOUDS.test(url.hostname)) throw fail('cloud');
    const file = url.hostname === 'github.com' && url.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
    if (file) return `https://raw.githubusercontent.com/${file[1]}/${file[2]}/${file[3]}`;
    url.hash = '';
    return url.href;
  }

  // The file's name (the last part of the path, with an extension when the type tells one) and its MIME type.
  function describe(url, contentType) {
    let name = new URL(url).pathname.split('/').filter(Boolean).pop() || '';
    try { name = decodeURIComponent(name); } catch {}
    name = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').slice(-120) || 'audio';
    let type = String(contentType || '').split(';')[0].trim().toLowerCase();
    let ext = name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
    if (!(ext in TYPES) && ext !== '1pr' && EXTENSIONS[type]) { ext = EXTENSIONS[type]; name += `.${ext}`; }
    if (!/^(audio|video)\//.test(type)) type = TYPES[ext] || type;   // many servers answer application/octet-stream
    return { name, type };
  }

  // onProgress(bytes, total): total is 0 when the server does not say it.
  async function download(url, { signal, onProgress } = {}) {
    const lost = (err) => {
      if (signal?.aborted) return fail('cancelled');
      if (typeof err?.code === 'string') return err;   // our own (the browser's errors have a number)
      return fail(globalThis.navigator?.onLine === false ? 'offline' : 'blocked');
    };
    try {
      const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal });
      if (!res.ok) throw fail('status', { status: res.status });
      const contentType = res.headers.get('Content-Type') || '';
      if (/^\s*text\/html/i.test(contentType)) throw fail('page');
      const total = Number(res.headers.get('Content-Length')) || 0;
      if (total > MAX_BYTES) throw fail('big');
      const reader = res.body.getReader(), parts = [];
      let bytes = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > MAX_BYTES) { reader.cancel().catch(() => {}); throw fail('big'); }
        parts.push(value);
        onProgress?.(bytes, total);
      }
      const { name, type } = describe(res.url || url, contentType);
      return new File(parts, name, { type });
    } catch (err) { throw lost(err); }
  }

  globalThis.AudioUrl = { address, parse, describe, download, MAX_BYTES };
})();
