/* Serves the website and its admin panel. Needs Node 18 or newer and nothing else.
     ADMIN_PASSWORD='a long password' node server.mjs        then open http://localhost:8080/admin
   Optional: PORT, HOST, DATA_DIR (texts and uploads, keep it safe), TRUST_PROXY=1 (behind your HTTPS proxy). */
import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  access,
  chown,
  constants,
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import './cms-core.js';

const { clean, md, esc } = globalThis.CMS;
const ROOT = dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || join(ROOT, 'data');
const PASSWORD = process.env.ADMIN_PASSWORD || '';
const READY = PASSWORD.length >= 12;
const PROXY = process.env.TRUST_PROXY === '1';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};
const HOURS = 12 * 3600e3;
const FOLDERS = [DATA, join(DATA, 'uploads'), join(DATA, 'history')];

/* Hosts often mount the data folder as root. In Docker we start as root, hand the folder to a
   normal user, then become that user for good. If it still can't be written, the website runs anyway. */
let noSave = '';
try {
  for (const f of FOLDERS) await mkdir(f, { recursive: true });
  const uid = +process.env.RUN_AS_UID;
  if (uid && process.getuid?.() === 0) {
    for (const f of FOLDERS) {
      await chown(f, uid, uid);
      for (const n of await readdir(f)) await chown(join(f, n), uid, uid);
    }
  }
} catch (e) {
  noSave = e.message;
}
if (+process.env.RUN_AS_UID && process.getuid?.() === 0) {
  process.setgroups([]);
  process.setgid(+process.env.RUN_AS_UID);
  process.setuid(+process.env.RUN_AS_UID);
}
try {
  for (const f of FOLDERS) await access(f, constants.W_OK);
} catch (e) {
  noSave = e.message;
}

let content = clean({});
try {
  content = clean(JSON.parse(await readFile(join(DATA, 'content.json'), 'utf8')));
} catch (e) {
  if (e.code !== 'ENOENT') {
    console.error('content.json could not be read. Fix it or restore a copy from history/.');
    process.exit(1);
  }
}

const sessions = new Map(),
  fails = new Map();
const hash = (s) => createHash('sha256').update(s).digest();
const ipOf = (q) =>
  (PROXY && q.headers['x-forwarded-for']?.split(',').pop().trim()) || q.socket.remoteAddress;
const secure = (q) => PROXY && q.headers['x-forwarded-proto'] === 'https';
const token = (q) => /(?:^|;\s*)cc_admin=([a-f0-9]{64})/.exec(q.headers.cookie || '')?.[1];
const signedIn = (q) => {
  const t = token(q);
  return !!t && (sessions.get(t) ?? 0) > Date.now();
};
const HEAD = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
};

function send(q, r, code, body, type, extra = {}) {
  let buf = Buffer.from(body);
  const h = { ...HEAD, 'Content-Type': type, Vary: 'Accept-Encoding', ...extra };
  if (
    /text|json|svg/.test(type) &&
    buf.length > 900 &&
    /\bgzip\b/.test(q.headers['accept-encoding'] || '')
  ) {
    buf = gzipSync(buf);
    h['Content-Encoding'] = 'gzip';
  }
  r.writeHead(code, { ...h, 'Content-Length': buf.length });
  r.end(q.method === 'HEAD' ? undefined : buf);
}
const json = (q, r, code, o, extra) =>
  send(q, r, code, JSON.stringify(o), 'application/json; charset=utf-8', {
    'Cache-Control': 'no-store',
    ...extra,
  });
function body(q, max) {
  return new Promise((ok, no) => {
    const parts = [];
    let n = 0;
    q.on('data', (d) => {
      n += d.length;
      if (n > max) {
        no(Object.assign(Error('That file is too large.'), { code: 413 }));
        q.pause();
      } else parts.push(d);
    });
    q.on('end', () => ok(Buffer.concat(parts)));
    q.on('error', no);
  });
}

/* Saved texts are written into the page before it is sent, so visitors and search engines never see the old ones. */
function render(html, page) {
  html = html.replace(
    /(<([a-z0-9]+)\b[^>]*\bdata-t="([\w-]+)"[^>]*>)[^<]*(?=<\/\2)/g,
    (all, open, tag, k) => (k in content.text ? open + esc(content.text[k]) : all)
  );
  html = html.replace(/<img\b[^>]*\bdata-i="([\w-]+)"[^>]*>/g, (all, k) => {
    const i = content.img[k];
    if (!i) return all;
    if (i.src) all = all.replace(/(\ssrc=")[^"]*/, (_, a) => a + esc(i.src));
    if (i.alt !== undefined) all = all.replace(/(\salt=")[^"]*/, (_, a) => a + esc(i.alt));
    return all;
  });
  html = html.replace(/<!--doc:([\w-]+)-->[\s\S]*?<!--\/doc-->/g, (all, k) =>
    k in content.doc ? md(content.doc[k]) : all
  );
  const seo = content.seo[page];
  if (seo?.title) {
    html = html.replace(/<title>[^<]*/, () => '<title>' + esc(seo.title));
    html = html.replace(
      /<meta\b[^>]*property="og:title"[^>]*>/,
      () => `<meta property="og:title" content="${esc(seo.title)}" />`
    );
  }
  if (seo?.desc) {
    html = html.replace(
      /<meta\b[^>]*name="description"[^>]*>/,
      () => `<meta name="description" content="${esc(seo.desc)}" />`
    );
    html = html.replace(
      /<meta\b[^>]*property="og:description"[^>]*>/,
      () => `<meta property="og:description" content="${esc(seo.desc)}" />`
    );
  }
  return html.replace(
    /<script src="cms-core\.js">/,
    () =>
      `<script type="application/json" id="cms-data">${JSON.stringify(content).replace(/</g, '\\u003c')}</script>\n<script src="cms-core.js">`
  );
}
const kindOf = (b) =>
  b.length < 12
    ? null
    : b.readUInt32BE(0) === 0x89504e47
      ? 'png'
      : b.readUInt16BE(0) === 0xffd8
        ? 'jpg'
        : b.toString('latin1', 0, 4) === 'GIF8'
          ? 'gif'
          : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'
            ? 'webp'
            : null;

let queue = Promise.resolve();
const oneAtATime = (f) => {
  const p = queue.then(f);
  queue = p.catch(() => {});
  return p;
};

async function api(q, r, path) {
  if (path === 'session' && q.method === 'GET')
    return json(q, r, 200, {
      ready: READY && !noSave,
      why: !READY
        ? 'Set ADMIN_PASSWORD (12 characters or more) on the server, then start it again.'
        : noSave
          ? "The server can't write to its data folder. Check the volume mounted at DATA_DIR."
          : '',
      signedIn: READY && !noSave && signedIn(q),
    });
  if (!READY)
    return json(q, r, 503, { error: 'Set ADMIN_PASSWORD (12 characters or more) on the server.' });
  /* Other websites can't send this header, so they can't act through a signed-in browser. */
  if (q.method !== 'GET' && q.headers['x-admin'] !== '1')
    return json(q, r, 403, { error: 'Not allowed.' });
  if (path === 'login' && q.method === 'POST') {
    const ip = ipOf(q),
      now = Date.now();
    for (const [k, v] of fails) if (v.until < now) fails.delete(k);
    const f = fails.get(ip) ?? { n: 0, until: now + 15 * 60e3 };
    if (f.n >= 8)
      return json(q, r, 429, { error: 'Too many tries. Wait 15 minutes, then try again.' });
    let given = '';
    try {
      given = String(JSON.parse(await body(q, 4096)).password ?? '');
    } catch {
      /* treated as wrong */
    }
    if (!timingSafeEqual(hash(given), hash(PASSWORD))) {
      f.n++;
      fails.set(ip, f);
      return json(q, r, 401, { error: "That password isn't right." });
    }
    fails.delete(ip);
    for (const [k, v] of sessions) if (v < now) sessions.delete(k);
    const t = randomBytes(32).toString('hex');
    sessions.set(t, now + HOURS);
    return json(
      q,
      r,
      200,
      { ok: true },
      {
        'Set-Cookie': `cc_admin=${t}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${HOURS / 1000}${secure(q) ? '; Secure' : ''}`,
      }
    );
  }
  if (!signedIn(q)) return json(q, r, 401, { error: 'Sign in first.' });
  if (path === 'logout' && q.method === 'POST') {
    sessions.delete(token(q));
    return json(q, r, 200, { ok: true });
  }
  if (path === 'content' && q.method === 'GET') return json(q, r, 200, content);
  if (path === 'content' && q.method === 'PUT') {
    const raw = JSON.parse(await body(q, 1e6));
    return oneAtATime(async () => {
      if (raw.rev !== content.rev)
        return json(q, r, 409, { error: 'Changed since you opened it.' });
      const next = clean({ ...raw, rev: content.rev + 1 }),
        text = JSON.stringify(next, null, 1);
      await writeFile(join(DATA, 'content.tmp'), text);
      await writeFile(join(DATA, 'history', `${String(next.rev).padStart(6, '0')}.json`), text);
      await rename(join(DATA, 'content.tmp'), join(DATA, 'content.json'));
      content = next;
      const old = (await readdir(join(DATA, 'history'))).sort().slice(0, -30);
      for (const f of old) await unlink(join(DATA, 'history', f)).catch(() => {});
      return json(q, r, 200, content);
    });
  }
  if (path === 'images' && q.method === 'POST') {
    const b = await body(q, 10e6),
      ext = kindOf(b);
    if (!ext) return json(q, r, 415, { error: 'Use a PNG, JPG, WebP or GIF image.' });
    const name = `${createHash('sha256').update(b).digest('hex').slice(0, 32)}.${ext}`;
    await writeFile(join(DATA, 'uploads', name), b);
    return json(q, r, 200, { src: 'uploads/' + name });
  }
  return json(q, r, 404, { error: 'Not found.' });
}

http
  .createServer(async (q, r) => {
    try {
      const u = new URL('http://x' + (q.url.startsWith('/') ? q.url : '/' + q.url));
      let path = decodeURIComponent(u.pathname).slice(1);
      if (path.startsWith('api/')) return await api(q, r, path.slice(4));
      if (!['GET', 'HEAD'].includes(q.method)) return send(q, r, 405, 'Not allowed', 'text/plain');
      if (path === 'healthz')
        return send(q, r, 200, 'ok', 'text/plain', { 'Cache-Control': 'no-store' });
      const redir = /^([\w-]+)(?:\.html|\/)$/.exec(path);
      if (redir) {
        const to = (redir[1] === 'index' ? '/' : '/' + redir[1]) + u.search;
        r.writeHead(301, { ...HEAD, Location: to, 'Content-Length': 0 });
        return r.end();
      }
      if (path === '') path = 'index.html';
      if (/^[\w-]+$/.test(path)) path += '.html';
      /* Only site files: names with letters, digits, - and _, at the top level or in these folders. */
      const m = /^(?:(img|fonts|uploads)\/)?[\w-]+(?:\.[\w-]+)*$/.exec(path),
        type = TYPES[extname(path)];
      const full = m && type && (m[1] === 'uploads' ? join(DATA, path) : join(ROOT, path));
      const info = full && (await stat(full).catch(() => null));
      if (!info?.isFile())
        return send(
          q,
          r,
          404,
          '<!DOCTYPE html><html lang="en"><meta name="viewport" content="width=device-width"><title>Page not found</title><body style="font:18px/1.5 system-ui;padding:10vw"><h1>Page not found</h1><p><a href="/">Go to the Chess Coach home page</a></p>',
          TYPES['.html']
        );
      const page = extname(path) === '.html',
        admin = path.startsWith('admin');
      const tag = `"${Math.round(info.mtimeMs).toString(36)}-${info.size}${page ? '-' + content.rev : ''}"`;
      const head = {
        ETag: tag,
        'Cache-Control':
          m[1] === 'uploads' || m[1] === 'fonts'
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
        ...(admin ? { 'X-Robots-Tag': 'noindex' } : {}),
      };
      const original = q.headers['x-original'] === '1';
      if (!original && q.headers['if-none-match'] === tag) {
        r.writeHead(304, { ...HEAD, ...head });
        return r.end();
      }
      const file = await readFile(full);
      if (page && !admin && !original)
        return send(q, r, 200, render(file.toString('utf8'), path.slice(0, -5)), type, head);
      send(q, r, 200, file, type, original ? { 'Cache-Control': 'no-store' } : head);
    } catch (e) {
      if (r.headersSent) return r.destroy();
      const bad = e instanceof SyntaxError || e instanceof URIError;
      if (!bad && !e.code) console.error(e);
      json(
        q,
        r,
        bad ? 400 : e.code === 413 ? 413 : 500,
        {
          error:
            e.code === 413
              ? e.message
              : bad
                ? 'The request could not be read.'
                : 'Something went wrong on the server.',
        },
        { Connection: 'close' }
      );
    }
  })
  .listen(+process.env.PORT || 8080, process.env.HOST || '0.0.0.0', () => {
    console.log(`Chess Coach website on port ${+process.env.PORT || 8080}`);
    if (noSave) console.log(`Edits can't be saved: ${noSave}`);
    if (!READY)
      console.log(
        'The admin panel is off. Set ADMIN_PASSWORD (12 characters or more) to turn it on.'
      );
  });
