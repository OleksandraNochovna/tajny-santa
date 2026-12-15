/* Testy automatyczne: npm test */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { webcrypto } = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const nacl = require(path.join(ROOT, 'lib', 'nacl-fast.min.js'));
const { createSanta, drawPermutation } = require(path.join(ROOT, 'serwer', 'rdzen.js'));
const { createApp } = require(path.join(ROOT, 'serwer', 'aplikacja.js'));
const poczta = require(path.join(ROOT, 'serwer', 'poczta.js'));
const { createClient } = require('./client');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.stack || e)); }
}

const NAMES = ['Sewa', 'Sasza', 'Lidia', 'Vitalij'];
const EMAILS = ['test+sewa@example.com', 'test+sasza@example.com', 'test+lidia@example.com', 'test+vitalij@example.com'];
const PEOPLE = NAMES.map((n, i) => ({ name: n, email: EMAILS[i] }));
const PASSWORDS = ['mech sowa latarnia', 'zażółć gęślą jaźń', 'Lidia-ma-kota-2026', 'paproć i kłos 🌲'];
const PAGE = 'https://przyklad-abc.trycloudflare.com/';

function fakePhoto(seed, size) {
  const b = Buffer.alloc(size);
  for (let i = 0; i < size; i++) b[i] = (i * 31 + seed * 7 + (i >> 5)) & 0xff;
  return 'data:image/jpeg;base64,' + b.toString('base64');
}
const LISTS = [
  { text: 'Zażółć gęślą jaźń! ŻÓŁĆ ĘĄŚ ŁŃ 🎄🧣✨👩‍👩‍👧\n\nDrugi akapit: książka o grzybach.\n\n\nTrzeci.',
    links: ['https://example.com/szal?kolor=zielony&r=1', 'https://example.pl/książka'],
    photos: [0, 1, 2, 3, 4, 5].map((i) => fakePhoto(i, 220000)) },
  { text: '<script>window.__xss=1</script><img src=x onerror="window.__xss=2">', links: ['https://example.com/a'], photos: [] },
  { text: '', links: ['https://example.com/tylko-link'], photos: [] },
  { text: '', links: [], photos: [fakePhoto(9, 1000)] }
];

function fakeMailer(failFor) {
  const sent = [];
  return { sent, failFor: failFor || [], send(m) { if (this.failFor.includes(m.to)) return Promise.reject(new Error('nie wyszło')); sent.push(m); return Promise.resolve(); } };
}

function newWorld(failFor) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'santa-test-'));
  const mailer = fakeMailer(failFor);
  const logs = [];
  const santa = createSanta({ dir, mailer, log: (m) => logs.push(m) });
  santa.setup(PEOPLE);
  return { dir, mailer, logs, santa, tokens: santa.load().tokens };
}
// Czeka, aż skończą się maile wysyłane w tle po losowaniu.
async function settle(w) { await w.santa.sendMails('results', true).catch(() => {}); await new Promise((r) => setTimeout(r, 20)); }

function clientFor(santa, hooks) {
  return createClient(async (body) => {
    const out = JSON.stringify(await santa.handle(JSON.parse(body)));
    if (hooks && hooks.after && hooks.after(body) === 'lose') throw new Error('sieć padła');
    return out;
  });
}

async function submitAll(santa, tokens, which) {
  const out = [];
  for (const i of which) {
    const c = clientFor(santa);
    const st = await c.SantaBackend.load(tokens[i]);
    assert.strictEqual(st.status, 'open');
    assert.strictEqual(st.name, NAMES[i]);
    out.push(await c.SantaBackend.submit(tokens[i], LISTS[i], PASSWORDS[i]));
  }
  return out;
}

function allServerData(dir) {
  const out = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f); else out.push({ name: path.relative(dir, f), data: fs.readFileSync(f, 'utf8') });
  });
  walk(dir);
  return out;
}

async function openBundle(santa, token, password) {
  const st = await santa.handle({ action: 'state', token });
  const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const pk = new Uint8Array(await webcrypto.subtle.deriveBits({ name: 'PBKDF2', salt: Buffer.from(st.salt, 'base64'), iterations: 600000, hash: 'SHA-256' }, key, 256));
  const encSk = new Uint8Array(Buffer.from(st.encSk, 'base64'));
  const sk = nacl.secretbox.open(encSk.subarray(24), encSk.subarray(0, 24), pk);
  const b = new Uint8Array(Buffer.from(st.bundle, 'base64'));
  return JSON.parse(Buffer.from(nacl.box.open(b.subarray(56), b.subarray(32, 56), b.subarray(0, 32), sk)).toString('utf8'));
}

const fakeSubmit = (token, sid) => ({ action: 'submit', token, pub: Buffer.alloc(32).toString('base64'), salt: Buffer.alloc(16).toString('base64'),
  iter: 600000, encSk: Buffer.alloc(72).toString('base64'), encK: Buffer.alloc(104).toString('base64'),
  encList: Buffer.alloc(100).toString('base64'), sid });

(async () => {
  console.log('\nTesty Tajnego Santy\n');

  await test('10 000 losowań: nikt nie ma siebie, każdy wylosowany raz, 9 układów wypada równie często', () => {
    const counts = {};
    for (let n = 0; n < 10000; n++) {
      const p = drawPermutation(4);
      p.forEach((v, i) => assert.notStrictEqual(v, i, 'ktoś wylosował siebie'));
      assert.deepStrictEqual([...p].sort(), [0, 1, 2, 3], 'ktoś wylosowany dwa razy');
      counts[p.join('')] = (counts[p.join('')] || 0) + 1;
    }
    const keys = Object.keys(counts).sort();
    assert.strictEqual(keys.length, 9, 'powinno być 9 układów, jest ' + keys.length);
    const exp = 10000 / 9;
    const chi2 = keys.reduce((s, k) => s + (counts[k] - exp) ** 2 / exp, 0);
    console.log('      układy: ' + keys.map((k) => k + '=' + counts[k]).join(' ') + '  (chi² = ' + chi2.toFixed(1) + ', próg 26,1)');
    assert(chi2 < 26.12, 'rozkład nierówny, chi² = ' + chi2);
  });

  await test('Kod nie używa Math.random()', () => {
    const src = ['serwer/rdzen.js', 'js/santa.js', 'js/app.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    assert(!/Math\.random/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
  });

  await test('Przygotowanie nie nadpisuje istniejących danych; tokeny mają 32 bajty', () => {
    const w = newWorld();
    assert.strictEqual(w.santa.setup(PEOPLE), false);
    assert.deepStrictEqual(w.santa.load().tokens, w.tokens);
    w.tokens.forEach((t) => assert(/^[A-Za-z0-9_-]{43}$/.test(t)));
    assert.strictEqual(new Set(w.tokens).size, 4);
  });

  await test('Zaproszenia: 4 maile po polsku z osobistym linkiem #t=TOKEN; drugi raz nic nie wysyła', async () => {
    const w = newWorld();
    assert.strictEqual((await w.santa.sendMails('invites')).total, 0, 'bez adresu strony nic nie idzie');
    await w.santa.setPageUrl(PAGE);
    await w.santa.sendMails('invites');
    assert.strictEqual(w.mailer.sent.length, 4);
    w.mailer.sent.forEach((m, i) => {
      assert.strictEqual(m.to, EMAILS[i]);
      assert.strictEqual(m.subject, 'Tajny Santa: wpisz swoją wish listę');
      assert(m.text.includes(PAGE + '#t=' + w.tokens[i]) && m.html.includes(PAGE + '#t=' + w.tokens[i]));
      assert(m.text.startsWith('Cześć, ' + NAMES[i] + '!'));
      assert(m.text.includes('Nie przesyłaj go nikomu') && m.text.includes('tylko raz'));
    });
    await w.santa.sendMails('invites');
    assert.strictEqual(w.mailer.sent.length, 4);
  });

  const W = newWorld();
  await W.santa.setPageUrl(PAGE);
  await W.santa.sendMails('invites');

  await test('Losowanie NIE rusza przy 3 listach', async () => {
    const r = await submitAll(W.santa, W.tokens, [0, 1, 2]);
    assert.deepStrictEqual(r.map((x) => x.drawn), [false, false, false]);
    assert.deepStrictEqual(r.map((x) => x.ready), [1, 2, 3]);
    assert.strictEqual(W.santa.load().stage, 'open');
    assert.strictEqual(W.mailer.sent.length, 4, 'tylko zaproszenia');
    const st = await W.santa.handle({ action: 'state', token: W.tokens[0] });
    assert.deepStrictEqual(Object.keys(st).sort(), ['name', 'ok', 'ready', 'status', 'total']);
    assert.strictEqual(st.status, 'submitted');
  });

  await test('Drugie wysłanie tej samej osoby jest odrzucone', async () => {
    const before = fs.readdirSync(path.join(W.dir, 'listy')).length;
    const r = await W.santa.handle(fakeSubmit(W.tokens[0], 'AAAAAAAAAAAAAAAAAAAAAAAA'));
    assert.deepStrictEqual(r, { ok: false, error: 'already' });
    assert.strictEqual(fs.readdirSync(path.join(W.dir, 'listy')).length, before);
  });

  await test('Błąd sieci po zapisie: ponowne „Wyślij” nie robi podwójnego zapisu', async () => {
    const w = newWorld();
    let lose = true;
    const c = clientFor(w.santa, { after: (body) => { if (lose && JSON.parse(body).action === 'submit') { lose = false; return 'lose'; } } });
    await c.SantaBackend.load(w.tokens[2]);
    await assert.rejects(c.SantaBackend.submit(w.tokens[2], LISTS[2], PASSWORDS[2]), (e) => e.code === 'network');
    assert.strictEqual(fs.readdirSync(path.join(w.dir, 'listy')).length, 1);
    const r = await c.SantaBackend.submit(w.tokens[2], LISTS[2], PASSWORDS[2]);
    assert.strictEqual(r.ready, 1);
    assert.strictEqual(fs.readdirSync(path.join(w.dir, 'listy')).length, 1, 'nie ma drugiego pliku');
  });

  await test('Losowanie rusza przy 4. liście, od razu i tylko raz; maile z wynikiem wychodzą same', async () => {
    const r = await submitAll(W.santa, W.tokens, [3]);
    assert.strictEqual(r[0].drawn, true);
    assert.strictEqual(r[0].ready, 4);
    assert.strictEqual(W.santa.load().stage, 'drawn');
    await settle(W);
    assert.strictEqual(W.mailer.sent.filter((m) => m.subject === 'Tajny Santa: losowanie gotowe!').length, 4);
  });

  await test('Mail z wynikiem: dobry temat, treść i link, bez imienia wylosowanej osoby', () => {
    const res = W.mailer.sent.filter((m) => m.subject === 'Tajny Santa: losowanie gotowe!');
    assert.strictEqual(res.length, 4);
    res.forEach((m) => {
      const idx = EMAILS.indexOf(m.to);
      assert(m.text.includes('Wszyscy wysłali listy. Kliknij, wpisz swoje hasło i zobacz, komu przygotowujesz prezent.'));
      assert(m.text.includes(PAGE + '#t=' + W.tokens[idx]));
      NAMES.forEach((n, j) => { if (j !== idx) assert(!m.text.includes(n) && !m.html.includes(n) && !m.subject.includes(n), 'cudze imię w mailu'); });
    });
  });

  const revealed = [];
  await test('Każdy odszyfrowuje swój wynik: nikt nie ma siebie, każdy wylosowany raz', async () => {
    for (let i = 0; i < 4; i++) {
      const c = clientFor(W.santa);
      assert.strictEqual((await c.SantaBackend.load(W.tokens[i])).status, 'drawn');
      revealed.push(await c.SantaBackend.reveal(W.tokens[i], PASSWORDS[i]));
    }
    revealed.forEach((r, i) => assert.notStrictEqual(r.name, NAMES[i]));
    assert.deepStrictEqual(revealed.map((r) => r.name).sort(), [...NAMES].sort());
  });

  await test('Polskie znaki, emoji, akapity i 6 zdjęć przechodzą przez szyfrowanie bez zmian', () => {
    revealed.forEach((r) => {
      const j = NAMES.indexOf(r.name);
      assert.strictEqual(JSON.stringify({ text: r.list.text, links: r.list.links, photos: r.list.photos }), JSON.stringify(LISTS[j]));
    });
    assert.strictEqual(revealed.find((r) => r.name === 'Sewa').list.photos.length, 6);
  });

  await test('Złe hasło nie działa', async () => {
    const c = clientFor(W.santa);
    await assert.rejects(c.SantaBackend.reveal(W.tokens[0], 'zle haslo 123'), (e) => e.code === 'badpass');
    await assert.rejects(c.SantaBackend.reveal(W.tokens[0], PASSWORDS[0] + ' '), (e) => e.code === 'badpass');
  });

  await test('Cudzy token z własnym hasłem nie działa', async () => {
    const c = clientFor(W.santa);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i !== j) {
      await assert.rejects(c.SantaBackend.reveal(W.tokens[j], PASSWORDS[i]), (e) => e.code === 'badpass');
    }
  });

  await test('Zły lub zmyślony token: „invalid”, bez żadnych danych', async () => {
    const t0 = W.tokens[0];
    for (const t of ['', 'abc', 'A'.repeat(43), t0.slice(0, 42) + (t0[42] === 'A' ? 'B' : 'A'), null, 12]) {
      assert.deepStrictEqual(await W.santa.handle({ action: 'state', token: t }), { ok: false, error: 'invalid' });
    }
    assert.deepStrictEqual(await W.santa.handle(null), { ok: false, error: 'bad' });
  });

  await test('Wszystkie 4 zaszyfrowane paczki mają tę samą długość', () => {
    const lens = W.santa.load().persons.map((p) => p.bundle.length);
    assert(lens.every((l) => l === lens[0]), lens.join(', '));
    console.log('      długość każdej paczki: ' + lens[0] + ' znaków');
  });

  await test('Po losowaniu w danych serwera NIE MA: wyniku, treści list, klucza prywatnego serwera ani kluczy K', async () => {
    const s = W.santa.load();
    assert(!('serverSk' in s), 'klucz prywatny serwera nadal jest');
    s.persons.forEach((p) => assert.deepStrictEqual(Object.keys(p).sort(), ['bundle', 'encSk', 'iter', 'pub', 'salt', 'sidHash']));
    const files = allServerData(W.dir);
    const state = files.filter((f) => f.name === 'stan.json').map((f) => f.data).join('') + W.logs.join('\n') + JSON.stringify(W.mailer.sent);
    const everything = state + files.map((f) => f.data).join('');
    for (let i = 0; i < 4; i++) {
      const b = await openBundle(W.santa, W.tokens[i], PASSWORDS[i]);
      assert(!everything.includes(b.k) && !everything.includes(Buffer.from(b.k, 'base64').toString('hex')), 'klucz K jest w danych serwera');
      assert(!state.includes(b.f), 'powiązanie osoba–plik jest jawnie w danych');
    }
    for (const l of LISTS) for (const x of [l.text, ...l.links]) if (x) assert(!everything.includes(x) && !everything.includes(JSON.stringify(x).slice(1, -1)), 'jawna treść: ' + x.slice(0, 20));
    for (const x of ['Zażółć', 'grzybach', 'tylko-link', 'example.com/szal', 'example.pl']) assert(!everything.includes(x), 'jawny fragment: ' + x);
    const noPeople = JSON.stringify(Object.assign({}, s, { people: [] }));
    NAMES.forEach((n) => assert(!noPeople.includes(n), 'imię poza listą uczestników'));
    assert(!fs.readdirSync(W.dir).some((f) => f.endsWith('.tmp')), 'zostały pliki tymczasowe');
  });

  await test('Komunikaty programu nie zdradzają tokenów, wyniku ani treści', () => {
    const all = W.logs.join('\n') + W.santa.status().join('\n');
    W.tokens.forEach((t) => assert(!all.includes(t)));
    assert(W.santa.status().includes('Gotowe listy: 4 z 4'));
    console.log('      stan: ' + W.santa.status().join(' | '));
  });

  await test('API dla jednej osoby zwraca tylko jej dane', async () => {
    const outs = await Promise.all(W.tokens.map((t) => W.santa.handle({ action: 'state', token: t })));
    outs.forEach((o) => assert.deepStrictEqual(Object.keys(o).sort(), ['bundle', 'encSk', 'iter', 'name', 'ok', 'ready', 'salt', 'status', 'total']));
    assert.strictEqual(new Set(outs.map((o) => o.bundle)).size, 4);
  });

  await test('Po losowaniu nie da się już nic wysłać', async () => {
    assert.strictEqual((await W.santa.handle(fakeSubmit(W.tokens[1], 'BBBBBBBBBBBBBBBBBBBBBBBB'))).error, 'already');
  });

  await test('Serwer sprawdza dane: rozmiar, format, klucz K', async () => {
    const w = newWorld();
    const base = fakeSubmit(w.tokens[0], 'CCCCCCCCCCCCCCCCCCCCCCCC');
    assert.strictEqual((await w.santa.handle(Object.assign({}, base, { encList: 'A'.repeat(9 * 1024 * 1024 + 4) }))).error, 'toolarge');
    assert.strictEqual((await w.santa.handle(Object.assign({}, base, { pub: 'AAAA' }))).error, 'bad');
    assert.strictEqual((await w.santa.handle(Object.assign({}, base, { iter: 1000 }))).error, 'bad');
    assert.strictEqual((await w.santa.handle(Object.assign({}, base, { encList: '<script>' }))).error, 'bad');
    assert.strictEqual((await w.santa.handle(base)).error, 'bad', 'K nie tym kluczem');
    assert.strictEqual(fs.readdirSync(path.join(w.dir, 'listy')).length, 0);
    assert.strictEqual((await w.santa.handle({ action: 'file', token: w.tokens[0], fileId: '0'.repeat(32) })).error, 'notyet');
    const c = clientFor(w.santa);
    await c.SantaBackend.load(w.tokens[0]);
    await assert.rejects(c.SantaBackend.submit(w.tokens[0], { text: '', links: [], photos: [fakePhoto(1, 7 * 1024 * 1024)] }, 'dlugie haslo'), (e) => e.code === 'toolarge');
  });

  await test('Nieudany mail jest zapamiętany; ponowna wysyłka go wysyła bez ponownego losowania', async () => {
    const bad = EMAILS[2];
    const w = newWorld([bad]);
    await w.santa.setPageUrl(PAGE);
    const r1 = await w.santa.sendMails('invites');
    assert.deepStrictEqual([r1.ok, r1.failed], [3, ['Lidia']]);
    await submitAll(w.santa, w.tokens, [0, 1, 2, 3]);
    await settle(w);
    assert.strictEqual(w.mailer.sent.length, 6, '3 zaproszenia + 3 wyniki');
    const bundles = w.santa.load().persons.map((p) => p.bundle);
    w.mailer.failFor = [];
    const r2 = await w.santa.sendMails('results');
    assert.strictEqual(r2.ok, 1);
    assert.strictEqual(w.mailer.sent[6].to, bad);
    assert.deepStrictEqual(w.santa.load().persons.map((p) => p.bundle), bundles, 'losowanie się nie zmieniło');
    assert.strictEqual((await w.santa.sendMails('results')).total, 0);
  });

  await test('Zmiana adresu tunelu: nowe linki idą tylko do tych, którzy mieli stare', async () => {
    const w = newWorld();
    await w.santa.setPageUrl(PAGE);
    await w.santa.sendMails('invites');
    await submitAll(w.santa, w.tokens, [0]);
    const NEW = 'https://nowy-adres.trycloudflare.com/';
    await w.santa.setPageUrl(NEW);
    const r = await w.santa.resendChangedLinks();
    assert.strictEqual(r.ok, 3, 'Sewa już wysłała listę, nie potrzebuje zaproszenia');
    w.mailer.sent.slice(-3).forEach((m) => { assert(m.text.includes(NEW + '#t=')); assert(m.text.includes('To jest nowy link')); });
    assert.strictEqual((await w.santa.resendChangedLinks()).total, 0);
  });

  await test('Mail przez prawdziwy nodemailer: polskie znaki w temacie, HTML i wersja tekstowa', async () => {
    const nodemailer = require('nodemailer');
    const t = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
    const m = poczta.gmailMailer('nadawca@gmail.com', 'abcdabcdabcdabcd', t);
    const mail = poczta.invite('Łucja', PAGE + '#t=' + 'x'.repeat(43));
    const info = await m.send({ to: 'odbiorca@example.com', subject: mail.subject, text: mail.text, html: mail.html });
    const raw = info.message.toString();
    assert(/Content-Type: multipart\/alternative/.test(raw), 'brak dwóch wersji');
    assert(/text\/plain; charset=utf-8/i.test(raw) && /text\/html; charset=utf-8/i.test(raw));
    const subj = /^Subject: (.+(?:\n .+)*)/m.exec(raw)[1].replace(/\n /g, ' ');
    const decoded = subj.replace(/=\?UTF-8\?([BQ])\?([^?]*)\?=\s*/gi, (_, enc, s) => enc.toUpperCase() === 'B'
      ? Buffer.from(s, 'base64').toString('utf8')
      : Buffer.from(s.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8'));
    assert.strictEqual(decoded.trim(), 'Tajny Santa: wpisz swoją wish listę');
    assert(/^From: Tajny Santa <nadawca@gmail.com>/m.test(raw));
  });

  /* ---------- Serwer HTTP ---------- */
  const H = newWorld();
  const server = createApp(H.santa);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;

  await test('Serwer HTTP wydaje tylko pliki strony; dane, ustawienia i kod serwera są niedostępne', async () => {
    for (const p of ['/', '/index.html', '/css/style.css', '/js/app.js', '/lib/nacl-fast.min.js', '/fonts/manrope-latin-400-normal.woff2', '/img/haft.svg']) {
      const r = await fetch(base + p);
      assert.strictEqual(r.status, 200, p);
      assert.strictEqual(r.headers.get('referrer-policy'), 'no-referrer');
      assert(r.headers.get('x-robots-tag').includes('noindex'));
      assert(r.headers.get('content-security-policy').includes("default-src 'self'"));
    }
    for (const p of ['/dane/stan.json', '/ustawienia.json', '/package.json', '/serwer/rdzen.js', '/tests/run-tests.js', '/README.md',
      '/css/../ustawienia.json', '/css/%2e%2e/package.json', '/js/..%2fpackage.json', '/narzedzia/cloudflared', '/.gitignore',
      '/node_modules/nodemailer/package.json', '/js/', '/lib/LICENSE-tweetnacl.txt/x']) {
      const r = await fetch(base + p);
      assert.strictEqual(r.status, 404, 'dostępne: ' + p);
    }
    assert.strictEqual((await fetch(base + '/api')).status, 404, 'GET /api');
  });

  await test('Dwa jednoczesne wysłania przez HTTP dają jedno losowanie (10 powtórzeń)', async () => {
    for (let rep = 0; rep < 10; rep++) {
      const w = newWorld();
      await w.santa.setPageUrl(PAGE);
      const srv = createApp(w.santa);
      await new Promise((r) => srv.listen(0, '127.0.0.1', r));
      const url = 'http://127.0.0.1:' + srv.address().port + '/api';
      await submitAll(w.santa, w.tokens, [0, 1]);
      const bodies = [];
      for (const i of [2, 3]) {
        let captured;
        const c = createClient(async (body) => {
          if (JSON.parse(body).action === 'submit') { captured = body; throw new Error('przechwycone'); }
          return JSON.stringify(await w.santa.handle(JSON.parse(body)));
        });
        await c.SantaBackend.load(w.tokens[i]);
        await c.SantaBackend.submit(w.tokens[i], LISTS[i], PASSWORDS[i]).catch(() => {});
        bodies.push(captured);
      }
      const outs = await Promise.all(bodies.map((b) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: b }).then((r) => r.json())));
      assert(outs.every((o) => o.ok), JSON.stringify(outs));
      assert.strictEqual(outs.filter((o) => o.drawn).length, 1, 'losowań: ' + outs.filter((o) => o.drawn).length);
      await settle(w);
      assert.strictEqual(w.mailer.sent.filter((m) => m.subject === 'Tajny Santa: losowanie gotowe!').length, 4);
      srv.close();
    }
  });

  await test('Za duże zapytanie HTTP jest odrzucone, a serwer działa dalej', async () => {
    await fetch(base + '/api', { method: 'POST', body: 'A'.repeat(11 * 1024 * 1024) }).catch(() => {});
    const ok = await fetch(base + '/api', { method: 'POST', body: '{"action":"state","token":"x"}' }).then((x) => x.json());
    assert.deepStrictEqual(ok, { ok: false, error: 'invalid' });
  });

  server.close();
  console.log('\nWynik: ' + passed + ' zaliczonych, ' + failed + ' niezaliczonych\n');
  process.exit(failed ? 1 : 0);
})();
