/* Testy automatyczne: node tests/run-tests.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { webcrypto } = require('crypto');
const nacl = require(path.join(__dirname, '..', 'lib', 'nacl-fast.min.js'));
const { createGas, TEST_CONFIG, ROOT } = require('./gas-mock');
const { createClient } = require('./client');

let passed = 0, failed = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); passed++; results.push('  ✓ ' + name); console.log('  ✓ ' + name); }
  catch (e) { failed++; results.push('  ✗ ' + name + '\n      ' + (e && e.stack || e)); console.log('  ✗ ' + name + '\n      ' + (e && e.stack || e)); }
}

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'santa-test-')); }

function newWorld(extra) {
  const gas = createGas(Object.assign({ dir: tmpDir(), config: TEST_CONFIG }, extra || {}));
  gas.ctx.setup();
  const tokens = JSON.parse(gas.props().tokens);
  return { gas, tokens };
}

function clientFor(gas, hooks) {
  return createClient((body) => new Promise((resolve, reject) => {
    if (hooks && hooks.before) hooks.before(body);
    const out = gas.postRaw(body);
    if (hooks && hooks.after && hooks.after(body, out) === 'lose') { reject(new Error('sieć padła')); return; }
    resolve(out);
  }));
}

const NAMES = ['Sewa', 'Sasza', 'Lidia', 'Vitalij'];
const PASSWORDS = ['mech sowa latarnia', 'zażółć gęślą jaźń', 'Lidia-ma-kota-2026', 'paproć i kłos 🌲'];

function fakePhoto(seed, size) {
  const b = Buffer.alloc(size);
  for (let i = 0; i < size; i++) b[i] = (i * 31 + seed * 7 + (i >> 5)) & 0xff;
  return 'data:image/jpeg;base64,' + b.toString('base64');
}

const LISTS = [
  { text: 'Zażółć gęślą jaźń! ŻÓŁĆ ĘĄŚ ŁŃ 🎄🧣✨👩‍👩‍👧\n\nDrugi akapit: książka o grzybach.\n\n\nTrzeci.',
    links: ['https://example.com/szal?kolor=zielony&r=1', 'https://example.pl/książka'],
    photos: [0, 1, 2, 3, 4, 5].map((i) => fakePhoto(i, 220000)) },
  { text: '<script>window.__xss=1</script><img src=x onerror="window.__xss=2">',
    links: ['https://example.com/a'], photos: [] },
  { text: '', links: ['https://example.com/tylko-link'], photos: [] },
  { text: '', links: [], photos: [fakePhoto(9, 1000)] }
];

async function submitAll(gas, tokens, which) {
  const out = [];
  for (const i of which) {
    const c = clientFor(gas);
    const st = await c.SantaBackend.load(tokens[i]);
    assert.strictEqual(st.status, 'open');
    assert.strictEqual(st.name, NAMES[i]);
    out.push(await c.SantaBackend.submit(tokens[i], LISTS[i], PASSWORDS[i]));
  }
  return out;
}

async function deriveSecret(gas, token, password) {
  const st = gas.post({ action: 'state', token });
  const salt = Buffer.from(st.salt, 'base64');
  const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const pk = new Uint8Array(await webcrypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, key, 256));
  const encSk = new Uint8Array(Buffer.from(st.encSk, 'base64'));
  const sk = nacl.secretbox.open(encSk.subarray(24), encSk.subarray(0, 24), pk);
  const b = new Uint8Array(Buffer.from(st.bundle, 'base64'));
  const plain = nacl.box.open(b.subarray(56), b.subarray(32, 56), b.subarray(0, 32), sk);
  return JSON.parse(Buffer.from(plain).toString('utf8'));
}

(async () => {
  console.log('\nTesty Tajnego Santy\n');

  await test('nacl.gs w Apps Script to ta sama biblioteka co lib/nacl-fast.min.js', () => {
    const gs = fs.readFileSync(path.join(ROOT, 'apps-script', 'nacl.gs'), 'utf8').split('\n');
    const lib = fs.readFileSync(path.join(ROOT, 'lib', 'nacl-fast.min.js'), 'utf8');
    assert.strictEqual(gs.slice(2).join('\n'), lib);
  });

  await test('10 000 losowań: nikt nie ma siebie, każdy wylosowany raz, 9 układów wypada równie często', () => {
    const { gas } = newWorld();
    gas.ctx.installPrng_();
    const counts = {};
    for (let n = 0; n < 10000; n++) {
      const p = Array.from(gas.ctx.drawPermutation_(4));
      for (let i = 0; i < 4; i++) assert.notStrictEqual(p[i], i, 'ktoś wylosował siebie');
      assert.deepStrictEqual([...p].sort(), [0, 1, 2, 3], 'ktoś wylosowany dwa razy');
      counts[p.join('')] = (counts[p.join('')] || 0) + 1;
    }
    const keys = Object.keys(counts);
    assert.strictEqual(keys.length, 9, 'powinno być dokładnie 9 układów, jest ' + keys.length);
    const exp = 10000 / 9;
    const chi2 = keys.reduce((s, k) => s + (counts[k] - exp) ** 2 / exp, 0);
    console.log('      układy: ' + keys.sort().map((k) => k + '=' + counts[k]).join(' ') + '  (chi² = ' + chi2.toFixed(1) + ', próg 26,1)');
    assert(chi2 < 26.12, 'rozkład nierówny, chi² = ' + chi2);
  });

  await test('setup() nie nadpisuje istniejących danych', () => {
    const { gas, tokens } = newWorld();
    gas.ctx.setup();
    assert.deepStrictEqual(JSON.parse(gas.props().tokens), tokens);
    assert(gas.logs().some((l) => l.includes('Dane już istnieją')));
    tokens.forEach((t) => assert(/^[A-Za-z0-9_-]{43}$/.test(t), 'token ma 32 bajty'));
  });

  await test('sendInvites(): 4 zaproszenia z osobistym linkiem (#t=TOKEN), po polsku', () => {
    const { gas, tokens } = newWorld();
    gas.ctx.sendInvites();
    const m = gas.mails();
    assert.strictEqual(m.length, 4);
    m.forEach((mail, i) => {
      assert.strictEqual(mail.to, EMAILS[i]);
      assert.strictEqual(mail.subject, 'Tajny Santa: wpisz swoją wish listę');
      assert(mail.body.includes('https://przyklad.github.io/tajny-santa/#t=' + tokens[i]));
      assert(mail.htmlBody.includes('#t=' + tokens[i]));
      assert(mail.body.includes('Cześć, ' + NAMES[i] + '!'));
      assert(mail.body.includes('Nie przesyłaj go nikomu'));
    });
    gas.ctx.sendInvites();
    assert.strictEqual(gas.mails().length, 4, 'drugie sendInvites() nie wysyła ponownie');
  });

  const W = newWorld();
  const { gas, tokens } = W;
  gas.ctx.sendInvites();

  await test('Losowanie NIE rusza przy 3 listach', async () => {
    const r = await submitAll(gas, tokens, [0, 1, 2]);
    assert.deepStrictEqual(r.map((x) => x.drawn), [false, false, false]);
    assert.deepStrictEqual(r.map((x) => x.ready), [1, 2, 3]);
    assert.strictEqual(JSON.parse(gas.props().state).stage, 'open');
    assert.strictEqual(gas.mails().length, 4, 'tylko zaproszenia');
    const st = gas.post({ action: 'state', token: tokens[0] });
    assert.strictEqual(st.status, 'submitted');
    assert.strictEqual(st.ready, 3);
    assert(!('bundle' in st) && !('encSk' in st), 'przed losowaniem nie ma czego zwracać');
    assert.deepStrictEqual(Object.keys(st).sort(), ['name', 'ok', 'ready', 'status', 'total']);
  });

  await test('Drugie wysłanie tej samej osoby jest odrzucone', async () => {
    const c = clientFor(gas);
    // załaduj klucz serwera przez osobę, która jeszcze nie wysłała, i spróbuj wysłać cudzym/już użytym tokenem
    const st = await c.SantaBackend.load(tokens[0]);
    assert.strictEqual(st.status, 'submitted');
    const filesBefore = gas.driveFiles().length;
    const r = gas.post({ action: 'submit', token: tokens[0], pub: Buffer.alloc(32).toString('base64'), salt: Buffer.alloc(16).toString('base64'),
      iter: 600000, encSk: Buffer.alloc(72).toString('base64'), encK: Buffer.alloc(104).toString('base64'),
      encList: Buffer.alloc(100).toString('base64'), sid: 'AAAAAAAAAAAAAAAAAAAAAAAA' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'already');
    assert.strictEqual(gas.driveFiles().length, filesBefore);
  });

  await test('Błąd sieci po zapisie: ponowne „Wyślij” nie robi podwójnego zapisu', async () => {
    const w = newWorld();
    let lose = true;
    const c = clientFor(w.gas, { after: (body) => { if (lose && JSON.parse(body).action === 'submit') { lose = false; return 'lose'; } } });
    await c.SantaBackend.load(w.tokens[2]);
    await assert.rejects(c.SantaBackend.submit(w.tokens[2], LISTS[2], PASSWORDS[2]), (e) => e.code === 'network');
    assert.strictEqual(w.gas.driveFiles().length, 1, 'serwer zapisał za pierwszym razem');
    const r = await c.SantaBackend.submit(w.tokens[2], LISTS[2], PASSWORDS[2]);
    assert.strictEqual(r.ready, 1);
    assert.strictEqual(w.gas.driveFiles().length, 1, 'nie ma drugiego pliku');
  });

  let mailsBeforeDraw;
  await test('Losowanie rusza przy 4. liście, od razu i tylko raz', async () => {
    mailsBeforeDraw = gas.mails().length;
    const r = await submitAll(gas, tokens, [3]);
    assert.strictEqual(r[0].drawn, true);
    assert.strictEqual(r[0].ready, 4);
    assert.strictEqual(JSON.parse(gas.props().state).stage, 'drawn');
    const results = gas.mails().slice(mailsBeforeDraw);
    assert.strictEqual(results.length, 4);
    // ponowne wywołanie draw_ nic nie zmienia
    const before = JSON.stringify(gas.props());
    gas.ctx.draw_();
    assert.strictEqual(JSON.stringify(gas.props()), before);
  });

  await test('Mail z wynikiem: dobry temat i treść, link, bez imienia wylosowanej osoby', () => {
    const results = gas.mails().slice(mailsBeforeDraw);
    results.forEach((m) => {
      const idx = EMAILS.indexOf(m.to);
      assert(idx >= 0);
      assert.strictEqual(m.subject, 'Tajny Santa: losowanie gotowe!');
      assert(m.body.includes('Wszyscy wysłali listy. Kliknij, wpisz swoje hasło i zobacz, komu przygotowujesz prezent.'));
      assert(m.body.includes('#t=' + tokens[idx]));
      for (let j = 0; j < 4; j++) if (j !== idx) {
        assert(!m.body.includes(NAMES[j]) && !m.htmlBody.includes(NAMES[j]) && !m.subject.includes(NAMES[j]), 'w mailu jest cudze imię');
      }
    });
  });

  const revealed = [];
  await test('Każdy odszyfrowuje swój wynik: nikt nie ma siebie, każdy wylosowany raz', async () => {
    for (let i = 0; i < 4; i++) {
      const c = clientFor(gas);
      const st = await c.SantaBackend.load(tokens[i]);
      assert.strictEqual(st.status, 'drawn');
      revealed.push(await c.SantaBackend.reveal(tokens[i], PASSWORDS[i]));
    }
    revealed.forEach((r, i) => assert.notStrictEqual(r.name, NAMES[i], NAMES[i] + ' wylosował(a) siebie'));
    assert.deepStrictEqual(revealed.map((r) => r.name).sort(), [...NAMES].sort());
  });

  await test('Polskie znaki, emoji, akapity i 6 zdjęć przechodzą przez szyfrowanie bez zmian', () => {
    revealed.forEach((r) => {
      const j = NAMES.indexOf(r.name);
      assert.strictEqual(JSON.stringify({ text: r.list.text, links: r.list.links, photos: r.list.photos }), JSON.stringify(LISTS[j]));
    });
    const sewa = revealed.find((r) => r.name === 'Sewa');
    assert.strictEqual(sewa.list.photos.length, 6);
  });

  await test('Złe hasło nie działa', async () => {
    const c = clientFor(gas);
    await assert.rejects(c.SantaBackend.reveal(tokens[0], 'zle haslo 123'), (e) => e.code === 'badpass');
    await assert.rejects(c.SantaBackend.reveal(tokens[0], PASSWORDS[0] + ' '), (e) => e.code === 'badpass');
  });

  await test('Cudzy token z własnym hasłem nie działa', async () => {
    const c = clientFor(gas);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i !== j) {
      await assert.rejects(c.SantaBackend.reveal(tokens[j], PASSWORDS[i]), (e) => e.code === 'badpass');
    }
  });

  await test('Zły lub zmyślony token: „invalid”, bez żadnych danych', () => {
    for (const t of ['', 'abc', 'A'.repeat(43), tokens[0].slice(0, 42) + (tokens[0][42] === 'A' ? 'B' : 'A'), null, 12]) {
      const r = gas.post({ action: 'state', token: t });
      assert.deepStrictEqual(r, { ok: false, error: 'invalid' });
    }
    assert.deepStrictEqual(JSON.parse(gas.postRaw('to nie json')), { ok: false, error: 'bad' });
  });

  await test('Wszystkie 4 zaszyfrowane paczki mają tę samą długość', () => {
    const p = gas.props();
    const lens = [0, 1, 2, 3].map((i) => JSON.parse(p['p' + i]).bundle.length);
    assert(lens.every((l) => l === lens[0]), 'długości: ' + lens.join(', '));
    console.log('      długość każdej paczki: ' + lens[0] + ' znaków');
  });

  await test('Po losowaniu na serwerze NIE MA: wyniku, treści list, klucza prywatnego serwera ani kluczy K', async () => {
    const p = gas.props();
    assert(!('serverSk' in p), 'klucz prywatny serwera nadal jest');
    for (let i = 0; i < 4; i++) {
      const person = JSON.parse(p['p' + i]);
      assert(!('encK' in person), 'zaszyfrowany K nadal jest');
      assert(!('fileId' in person), 'powiązanie osoba–plik nadal jest');
      assert.deepStrictEqual(Object.keys(person).sort(), ['bundle', 'encSk', 'iter', 'pub', 'salt', 'sidHash']);
    }
    const serverData = JSON.stringify(p) + JSON.stringify(gas.logs()) + JSON.stringify(gas.mails());
    const everything = serverData + JSON.stringify(gas.driveFiles().map((f) => f.data));
    // klucze K (odczytane przez prawowitych właścicieli) nie występują nigdzie
    for (let i = 0; i < 4; i++) {
      const b = await deriveSecret(gas, tokens[i], PASSWORDS[i]);
      const kHex = Buffer.from(b.k, 'base64').toString('hex');
      assert(!everything.includes(b.k) && !everything.includes(kHex), 'klucz K jest w danych serwera');
      assert(!serverData.includes(b.f), 'powiązanie z plikiem jest jawnie w danych serwera');
    }
    // treść list nie występuje nigdzie (ani w Properties, ani w plikach, ani w logach, ani w mailach)
    for (const l of LISTS) {
      for (const s of [l.text, ...l.links]) if (s) assert(!everything.includes(s) && !everything.includes(JSON.stringify(s).slice(1, -1)), 'jawna treść listy: ' + s.slice(0, 20));
    }
    for (const s of ['Zażółć', 'Za\\u017c', 'grzybach', 'tylko-link', 'example.com/szal', 'example.pl']) assert(!everything.includes(s), 'jawny fragment: ' + s);
    // w zapisanych danych imiona są tylko na liście uczestników (state.people), nigdzie przy paczkach
    const noPeople = JSON.stringify(Object.assign({}, p, { state: '' }));
    for (const n of NAMES) assert(!noPeople.includes(n), 'imię poza listą uczestników: ' + n);
  });

  await test('Logi nie zdradzają tokenów, wyniku ani treści', () => {
    gas.ctx.status();
    const logs = gas.logs().join('\n');
    tokens.forEach((t) => assert(!logs.includes(t)));
    assert(logs.includes('Gotowe listy: 4 z 4'));
    assert(logs.includes('Losowanie: TAK'));
    console.log('      status(): ' + gas.logs().slice(-5).join(' | '));
  });

  await test('API dla jednej osoby zwraca tylko jej dane', () => {
    const outs = tokens.map((t) => gas.post({ action: 'state', token: t }));
    outs.forEach((o) => assert.deepStrictEqual(Object.keys(o).sort(), ['bundle', 'encSk', 'iter', 'name', 'ok', 'ready', 'salt', 'status', 'total']));
    const bundles = new Set(outs.map((o) => o.bundle));
    assert.strictEqual(bundles.size, 4);
  });

  await test('Po losowaniu nie da się już nic wysłać', async () => {
    const r = gas.post({ action: 'submit', token: tokens[1], pub: Buffer.alloc(32).toString('base64'), salt: Buffer.alloc(16).toString('base64'),
      iter: 600000, encSk: Buffer.alloc(72).toString('base64'), encK: Buffer.alloc(104).toString('base64'),
      encList: Buffer.alloc(100).toString('base64'), sid: 'BBBBBBBBBBBBBBBBBBBBBBBB' });
    assert.strictEqual(r.error, 'already');
  });

  await test('Serwer sprawdza dane: rozmiar, format', async () => {
    const w = newWorld();
    const c = clientFor(w.gas);
    await c.SantaBackend.load(w.tokens[0]);
    const base = { action: 'submit', token: w.tokens[0], pub: Buffer.alloc(32).toString('base64'), salt: Buffer.alloc(16).toString('base64'),
      iter: 600000, encSk: Buffer.alloc(72).toString('base64'), encK: Buffer.alloc(104).toString('base64'),
      encList: Buffer.alloc(100).toString('base64'), sid: 'CCCCCCCCCCCCCCCCCCCCCCCC' };
    assert.strictEqual(w.gas.post(Object.assign({}, base, { encList: 'A'.repeat(9 * 1024 * 1024 + 4) })).error, 'toolarge');
    assert.strictEqual(w.gas.post(Object.assign({}, base, { pub: 'AAAA' })).error, 'bad');
    assert.strictEqual(w.gas.post(Object.assign({}, base, { iter: 1000 })).error, 'bad');
    assert.strictEqual(w.gas.post(Object.assign({}, base, { encList: '<script>' })).error, 'bad');
    // K zaszyfrowany nie tym kluczem serwera → odrzucone
    assert.strictEqual(w.gas.post(base).error, 'bad');
    assert.strictEqual(w.gas.driveFiles().length, 0);
    // pobranie pliku przed losowaniem → odmowa
    assert.strictEqual(w.gas.post({ action: 'file', token: w.tokens[0], fileId: 'F' + '0'.repeat(32) }).error, 'notyet');
    // przy zbyt dużej liście przeglądarka też odmawia
    const big = { text: '', links: [], photos: [fakePhoto(1, 7 * 1024 * 1024)] };
    await assert.rejects(c.SantaBackend.submit(w.tokens[0], big, 'dlugie haslo'), (e) => e.code === 'toolarge');
  });

  await test('Nieudany mail jest zapamiętany, resendEmails() go wysyła bez ponownego losowania', async () => {
    const dir = tmpDir();
    const bad = 'test+lidia@example.com';
    let gas2 = createGas({ dir, config: TEST_CONFIG, failEmails: [bad] });
    gas2.ctx.setup();
    const t2 = JSON.parse(gas2.props().tokens);
    gas2.ctx.sendInvites();
    assert.strictEqual(gas2.mails().length, 3);
    assert.deepStrictEqual(JSON.parse(gas2.props().state).invites, [true, true, false, true]);
    await submitAll(gas2, t2, [0, 1, 2, 3]);
    assert.strictEqual(gas2.mails().length, 6, '3 zaproszenia + 3 wyniki');
    const bundlesBefore = [0, 1, 2, 3].map((i) => JSON.parse(gas2.props()['p' + i]).bundle);
    gas2 = createGas({ dir, config: TEST_CONFIG }); // poczta znowu działa
    gas2.ctx.resendEmails();
    const m = gas2.mails();
    assert.strictEqual(m.length, 7);
    assert.strictEqual(m[6].to, bad);
    assert.strictEqual(m[6].subject, 'Tajny Santa: losowanie gotowe!');
    assert.deepStrictEqual(JSON.parse(gas2.props().state).results, [true, true, true, true]);
    assert.deepStrictEqual([0, 1, 2, 3].map((i) => JSON.parse(gas2.props()['p' + i]).bundle), bundlesBefore, 'losowanie się nie zmieniło');
    gas2.ctx.resendEmails();
    assert.strictEqual(gas2.mails().length, 7, 'nic więcej nie wysyła');
  });

  await test('resetAll(): pierwsze kliknięcie tylko ostrzega, drugie kasuje wszystko', () => {
    const w = newWorld();
    w.gas.ctx.resetAll();
    assert(w.gas.props().state, 'po pierwszym kliknięciu dane zostają');
    assert(w.gas.logs().some((l) => l.includes('jeszcze raz w ciągu 2 minut')));
    w.gas.ctx.resetAll();
    assert.deepStrictEqual(w.gas.props(), {});
    w.gas.ctx.setup();
    assert.notDeepStrictEqual(JSON.parse(w.gas.props().tokens), w.tokens, 'nowe tokeny');
  });

  await test('Dwa jednoczesne wysłania (osobne procesy) dają jedno losowanie — 5 powtórzeń', async () => {
    for (let rep = 0; rep < 5; rep++) {
      const r = await concurrentRun(false);
      assert.strictEqual(r.draws, 1, 'losowań: ' + r.draws);
      assert.strictEqual(r.resultMails, 4, 'maili z wynikiem: ' + r.resultMails);
      assert(r.oks.every(Boolean), 'oba wysłania przyjęte');
    }
  });

  await test('Kontrola testu: BEZ blokady ten sam scenariusz psuje się (test potrafi wykryć błąd)', async () => {
    let broken = 0, tries = 0;
    while (tries < 10 && !broken) {
      tries++;
      const r = await concurrentRun(true);
      if (r.draws !== 1 || r.resultMails !== 4) {
        broken++;
        console.log('      bez blokady, próba ' + tries + ': losowań ' + r.draws + ', maili z wynikiem ' + r.resultMails);
      }
    }
    assert(broken > 0, 'bez blokady wyścig nie wystąpił, więc test nie jest przekonujący');
  });

  console.log('\nWynik: ' + passed + ' zaliczonych, ' + failed + ' niezaliczonych\n');
  process.exit(failed ? 1 : 0);
})();

const EMAILS = ['test+sewa@example.com', 'test+sasza@example.com', 'test+lidia@example.com', 'test+vitalij@example.com'];

// Dwie osoby wysyłają listę w tej samej chwili, z dwóch osobnych procesów.
async function concurrentRun(noLock) {
  const dir = tmpDir();
  const gas = createGas({ dir, config: TEST_CONFIG });
  gas.ctx.setup();
  const tokens = JSON.parse(gas.props().tokens);
  await submitAll(gas, tokens, [0, 1]);
  const payloads = [];
  for (const i of [2, 3]) {
    let captured = null;
    const c = createClient((body) => {
      const o = JSON.parse(body);
      if (o.action === 'submit') { captured = body; return Promise.reject(new Error('przechwycone')); }
      return Promise.resolve(gas.postRaw(body));
    });
    await c.SantaBackend.load(tokens[i]);
    await c.SantaBackend.submit(tokens[i], LISTS[i], PASSWORDS[i]).catch(() => {});
    const f = path.join(dir, 'payload' + i + '.json');
    fs.writeFileSync(f, captured);
    payloads.push(f);
  }
  const startAt = Date.now() + 400;
  const outs = await Promise.all(payloads.map((f) => new Promise((resolve, reject) => {
    const ch = spawn(process.execPath, [path.join(__dirname, 'concurrent-worker.js'), dir, f, String(startAt), noLock ? '1' : '0']);
    let out = '';
    ch.stdout.on('data', (d) => { out += d; });
    ch.stderr.on('data', (d) => { out += d; });
    ch.on('close', () => { try { resolve(JSON.parse(out)); } catch (e) { reject(new Error(out)); } });
  })));
  const resultMails = gas.mails().filter((m) => m.subject === 'Tajny Santa: losowanie gotowe!').length;
  return { draws: outs.filter((o) => o.drawn).length, resultMails, oks: outs.map((o) => o.ok) };
}
