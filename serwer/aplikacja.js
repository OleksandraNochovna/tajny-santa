/* Tajny Santa: serwer HTTP. Wydaje TYLKO pliki strony (index.html, css, js, lib, fonts, img)
 * i przyjmuje zapytania POST /api. Nie zapisuje żadnych logów zapytań. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ALLOWED_DIRS = ['css', 'js', 'lib', 'fonts', 'img'];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8'
};
const MAX_BODY = 10 * 1024 * 1024;
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob: data:; " +
  "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function commonHeaders(res) {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('Cache-Control', 'no-store');
}

function staticFile(urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch (e) { return null; }
  if (rel === '/' || rel === '/index.html') return path.join(ROOT, 'index.html');
  const parts = rel.split('/').filter(Boolean);
  if (parts.length !== 2 || !ALLOWED_DIRS.includes(parts[0])) return null;
  if (!/^[A-Za-z0-9._-]+$/.test(parts[1]) || parts[1].startsWith('.')) return null;
  if (!TYPES[path.extname(parts[1])]) return null;
  const f = path.join(ROOT, parts[0], parts[1]);
  if (!f.startsWith(path.join(ROOT, parts[0]) + path.sep)) return null;
  return f;
}

function createApp(santa) {
  return http.createServer((req, res) => {
    commonHeaders(res);
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/api' && req.method === 'POST') {
      const chunks = [];
      let size = 0, tooBig = false;
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) { tooBig = true; req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', async () => {
        let out;
        if (tooBig) out = { ok: false, error: 'toolarge' };
        else {
          let body;
          try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { body = null; }
          out = body ? await santa.handle(body) : { ok: false, error: 'bad' };
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(out));
      });
      req.on('error', () => {});
      req.on('close', () => {
        if (tooBig && !res.headersSent) { try { res.writeHead(413); res.end(); } catch (e) { /* */ } }
      });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    const f = staticFile(urlPath);
    if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Nie ma takiej strony.'); return; }
    fs.stat(f, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Nie ma takiej strony.'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)], 'Content-Length': st.size });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(f).pipe(res);
    });
  });
}

module.exports = { createApp, staticFile };
