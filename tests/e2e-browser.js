/* Test całej ścieżki w prawdziwej przeglądarce (Chromium + Playwright):
 * prawdziwa strona i szyfrowanie, a zapytania do Apps Script trafiają do makiety serwera.
 * Uruchom: node tests/e2e-browser.js [folder_ze_zdjęciami_jpg] */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');
const { createGas, TEST_CONFIG, ROOT } = require('./gas-mock');

const API = 'https://script.google.com/macros/s/TEST/exec';
const NAMES = ['Sewa', 'Sasza', 'Lidia', 'Vitalij'];
const PASS = ['mech sowa latarnia', 'zażółć gęślą jaźń', 'paproć i kłos 🌲', 'Vitalij-2026-zima'];
const TEXTS = [
  'Ciepły szal 🧣 w kolorze butelkowej zieleni.\n\nKsiążka o grzybach — Zażółć gęślą jaźń.',
  '<script>window.__xss=1</script><img src=x onerror="window.__xss=2"> <b>pogrubione?</b>',
  'Coś ładnego do kuchni.',
  ''
];
const LINKS = [['allegro.pl/oferta/szal'], ['https://example.com/a?x=1&y=2'], [], ['example.org/zielnik']];

let passed = 0, failed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.stack || e)); }
}

function serve() {
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = path.join(ROOT, u === '/' ? 'index.html' : u);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, () => r(srv)));
}

(async () => {
  console.log('\nTest w przeglądarce\n');
  const photoDir = process.argv[2];
  const photos = photoDir ? fs.readdirSync(photoDir).filter((f) => /\.jpe?g$/i.test(f)).map((f) => path.join(photoDir, f)) : [];
  const gas = createGas({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'santa-e2e-')), config: TEST_CONFIG });
  gas.ctx.setup();
  gas.ctx.sendInvites();
  const tokens = JSON.parse(gas.props().tokens);
  const srv = await serve();
  const base = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const headersSeen = [];

  async function openPage(i) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
    await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "window.SANTA_CONFIG = { API_URL: '" + API + "' };" }));
    await page.route(API, (r) => {
      const req = r.request();
      headersSeen.push({ method: req.method(), ct: req.headers()['content-type'] });
      r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: gas.postRaw(req.postData()) });
    });
    await page.goto(base + 'index.html#t=' + tokens[i]);
    return page;
  }

  async function submitAs(i, opts) {
    const page = await openPage(i);
    await page.waitForSelector('#screen-form:not([hidden])');
    assert.strictEqual(await page.textContent('#form-name'), NAMES[i]);
    if (TEXTS[i]) await page.fill('#wish-text', TEXTS[i]);
    for (let k = 0; k < LINKS[i].length; k++) {
      if (k > 0) await page.click('#add-link');
      await page.fill('#links .link-row:nth-child(' + (k + 1) + ') input', LINKS[i][k]);
    }
    if (opts && opts.photos && opts.photos.length) {
      await page.setInputFiles('#photo-input', opts.photos);
      await page.waitForFunction((n) => document.querySelectorAll('#thumbs .thumb').length === n, Math.min(6, opts.photos.length), { timeout: 20000 });
    }
    if (opts && opts.before) await opts.before(page);
    await page.fill('#pass1', PASS[i]);
    await page.fill('#pass2', PASS[i]);
    await page.click('#send-btn');
    await page.waitForSelector('#confirm:not([hidden])');
    await page.click('#confirm-yes');
    return page;
  }

  await step('Brak tokenu w linku → ekran „Ten link nie działa”', async () => {
    const p = await openPage(0);
    await p.goto(base + 'index.html');
    await p.waitForSelector('#screen-badlink:not([hidden])');
    await p.goto(base + 'index.html#t=' + 'Z'.repeat(43));
    await p.waitForSelector('#screen-badlink:not([hidden])');
    await p.context().close();
  });

  await step('Szkic tekstu i linków wraca po odświeżeniu; hasła nie ma w localStorage', async () => {
    const p = await openPage(0);
    await p.waitForSelector('#screen-form:not([hidden])');
    await p.fill('#wish-text', 'szkic: żółw 🐢');
    await p.fill('#links input', 'example.com/x');
    await p.fill('#pass1', 'tajne haslo 123');
    await p.waitForTimeout(500);
    await p.reload();
    await p.waitForSelector('#screen-form:not([hidden])');
    assert.strictEqual(await p.inputValue('#wish-text'), 'szkic: żółw 🐢');
    assert.strictEqual(await p.inputValue('#links input'), 'example.com/x');
    assert.strictEqual(await p.inputValue('#pass1'), '');
    const ls = await p.evaluate(() => JSON.stringify(localStorage));
    assert(!ls.includes('tajne haslo'), 'hasło w localStorage!');
    await p.context().close();
  });

  await step('Pusta lista i link „javascript:” są odrzucane przed wysłaniem', async () => {
    const p = await openPage(0);
    await p.waitForSelector('#screen-form:not([hidden])');
    await p.fill('#wish-text', '');
    await p.fill('#links input', '');
    await p.fill('#pass1', 'abcdefgh'); await p.fill('#pass2', 'abcdefgh');
    await p.click('#send-btn');
    assert((await p.textContent('#form-error')).includes('Wpisz choć jedno życzenie'));
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'javascript://%0aalert(1)']) {
      await p.fill('#links input', bad);
      await p.click('#send-btn');
      assert((await p.textContent('#form-error')).includes('Ten link wygląda na błędny'), 'przepuszczony: ' + bad);
      assert(await p.isHidden('#confirm'));
    }
    await p.fill('#pass1', 'krótkie'); await p.fill('#links input', '');
    await p.fill('#wish-text', 'coś');
    await p.click('#send-btn');
    assert((await p.textContent('#form-error')).includes('co najmniej 8 znaków'));
    await p.context().close();
  });

  await step('3 osoby wysyłają listy (jedna z 6 prawdziwymi zdjęciami); losowania jeszcze nie ma', async () => {
    for (const i of [0, 1, 2]) {
      const p = await submitAs(i, i === 0 ? { photos } : null);
      await p.waitForSelector('#screen-wait:not([hidden])', { timeout: 60000 });
      assert.strictEqual(await p.textContent('#ready-count'), String(i + 1));
      assert.strictEqual(await p.textContent('#ready-total'), '4');
      const ls = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tajny-santa')).length);
      assert.strictEqual(ls, 0, 'szkic nie został usunięty po wysłaniu');
      assert.deepStrictEqual(p.errors, []);
      await p.context().close();
    }
    assert.strictEqual(JSON.parse(gas.props().state).stage, 'open');
    if (photos.length) {
      const f = gas.driveFiles().map((x) => x.data.length).sort((a, b) => b - a)[0];
      console.log('      największa zaszyfrowana lista (6 zdjęć): ' + (f / 1024 / 1024).toFixed(2) + ' MB');
    }
  });

  await step('Ponowne otwarcie linku po wysłaniu → ekran czekania, bez treści listy', async () => {
    const p = await openPage(1);
    await p.waitForSelector('#screen-wait:not([hidden])');
    const txt = await p.textContent('body');
    assert(!txt.includes('pogrubione'));
    await p.context().close();
  });

  await step('Zapytania idą jako POST z Content-Type text/plain (bez preflightu CORS)', () => {
    assert(headersSeen.length > 0);
    headersSeen.forEach((h) => { assert.strictEqual(h.method, 'POST'); assert.strictEqual(h.ct, 'text/plain;charset=utf-8'); });
  });

  await step('4. osoba wysyła listę → losowanie od razu, ekran wyniku, 4 maile', async () => {
    const p = await submitAs(3);
    await p.waitForSelector('#screen-result:not([hidden])', { timeout: 60000 });
    assert.strictEqual(JSON.parse(gas.props().state).stage, 'drawn');
    assert.strictEqual(gas.mails().filter((m) => m.subject === 'Tajny Santa: losowanie gotowe!').length, 4);
    await p.context().close();
  });

  const seen = [];
  await step('Każdy: złe hasło → komunikat; dobre hasło → imię i lista; <script> nic nie uruchamia', async () => {
    for (let i = 0; i < 4; i++) {
      const p = await openPage(i);
      await p.waitForSelector('#screen-result:not([hidden])');
      await p.fill('#unlock-pass', 'zupełnie złe hasło');
      await p.click('#unlock-btn');
      await p.waitForSelector('#unlock-error:not([hidden])', { timeout: 30000 });
      assert.strictEqual(await p.textContent('#unlock-error'), 'To nie to hasło, spróbuj jeszcze raz.');
      await p.fill('#unlock-pass', PASS[i]);
      await p.click('#unlock-btn');
      await p.waitForSelector('#reveal:not([hidden])', { timeout: 30000 });
      const name = await p.textContent('#target-name');
      assert.notStrictEqual(name, NAMES[i]);
      seen.push(name);
      const j = NAMES.indexOf(name);
      if (TEXTS[j]) assert.strictEqual(await p.textContent('#target-text'), TEXTS[j]);
      else assert(await p.isHidden('#target-text-card'));
      const hrefs = await p.$$eval('#target-links a', (as) => as.map((a) => [a.href, a.target, a.rel]));
      assert.strictEqual(hrefs.length, LINKS[j].length);
      hrefs.forEach((h) => { assert(/^https?:\/\//.test(h[0])); assert.strictEqual(h[1], '_blank'); assert.strictEqual(h[2], 'noopener noreferrer'); });
      const nPhotos = await p.$$eval('#target-photos img', (x) => x.length);
      assert.strictEqual(nPhotos, j === 0 ? Math.min(6, photos.length) : 0);
      if (nPhotos) {
        const info = await p.$$eval('#target-photos img', (imgs) => imgs.map((im) => {
          const bin = atob(im.src.split(',')[1]);
          return { w: im.naturalWidth, h: im.naturalHeight, exif: bin.indexOf('Exif\u0000') !== -1, gps: bin.indexOf('GPS') !== -1 };
        }));
        info.forEach((x) => {
          assert(Math.max(x.w, x.h) <= 1200 && Math.max(x.w, x.h) >= 1199, 'zły rozmiar zdjęcia: ' + x.w + '×' + x.h);
          assert(!x.exif && !x.gps, 'zdjęcie ma dane EXIF/GPS');
        });
        console.log('      zdjęcia po zmniejszeniu: ' + info.map((x) => x.w + '×' + x.h).join(', ') + ', bez EXIF i GPS');
        await p.click('#target-photos .thumb');
        assert(await p.isVisible('#lightbox'));
        await p.click('#lightbox');
        assert(await p.isHidden('#lightbox'));
      }
      assert.strictEqual(await p.evaluate(() => window.__xss), undefined, 'wstrzyknięty skrypt się uruchomił!');
      assert.strictEqual(await p.$$eval('#reveal script, #reveal img[onerror], #reveal b', (x) => x.length), 0);
      assert((await p.textContent('.secret')).includes('Nikomu nie mów, kogo masz!'));
      assert.deepStrictEqual(p.errors, []);
      if (i === 0) await p.screenshot({ path: path.join(os.tmpdir(), 'santa-e2e-wynik.png'), fullPage: true });
      await p.context().close();
    }
    assert.deepStrictEqual([...seen].sort(), [...NAMES].sort(), 'każdy wylosowany dokładnie raz');
  });

  await browser.close();
  srv.close();
  console.log('\nWynik: ' + passed + ' zaliczonych, ' + failed + ' niezaliczonych\n');
  process.exit(failed ? 1 : 0);
})();
