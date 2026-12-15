/* Tajny Santa: rdzeń serwera (dane, losowanie, maile).
 *
 * Wynik losowania nigdzie nie jest zapisany w jawnej postaci. Nie dodawaj tu
 * console.log z treścią list, kluczami ani wynikiem.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const nacl = require('../lib/nacl-fast.min.js'); // ta sama biblioteka co w przeglądarce; w Node losowość z crypto.randomBytes
const poczta = require('./poczta');

const N = 4;
const PBKDF2_ITERATIONS = 600000;
const BUNDLE_SIZE = 512;               // stała długość paczki z wynikiem (taka sama jak w js/santa.js)
const MAX_LIST_B64 = 9 * 1024 * 1024;  // limit rozmiaru zaszyfrowanej listy (taki sam jak w js/santa.js)

function apiError(code) { const e = new Error(code); e.apiCode = code; return e; }
const b64 = (u8) => Buffer.from(u8).toString('base64');
const fromB64 = (s) => new Uint8Array(Buffer.from(s, 'base64'));
const sha256hex = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');

// Liczba losowa 0..max-1 bez „modulo bias” (odrzucamy bajty spoza pełnych przedziałów).
function randomInt(max) {
  const limit = 256 - (256 % max);
  for (;;) {
    const b = nacl.randomBytes(1)[0];
    if (b < limit) return b % max;
  }
}

// Losowa permutacja bez osób, które trafiły na siebie. Fisher-Yates; przy trafieniu na siebie losujemy całość od nowa.
function drawPermutation(n) {
  for (;;) {
    const p = [];
    for (let i = 0; i < n; i++) p.push(i);
    for (let j = n - 1; j > 0; j--) {
      const r = randomInt(j + 1);
      const t = p[j]; p[j] = p[r]; p[r] = t;
    }
    if (p.every((v, i) => v !== i)) return p;
  }
}

// Szyfrowanie dla klucza publicznego: jednorazowa para kluczy (32 B) + nonce (24 B) + box.
function sealTo(msg, publicKey) {
  const eph = nacl.box.keyPair();
  const nonce = nacl.randomBytes(24);
  const box = nacl.box(msg, nonce, publicKey, eph.secretKey);
  eph.secretKey.fill(0);
  const out = new Uint8Array(32 + 24 + box.length);
  out.set(eph.publicKey, 0); out.set(nonce, 32); out.set(box, 56);
  return out;
}
function openFrom(box, secretKey) {
  if (!box || box.length < 32 + 24 + 16 || !secretKey || secretKey.length !== 32) return null;
  return nacl.box.open(box.subarray(56), box.subarray(32, 56), box.subarray(0, 32), secretKey);
}

// Wyrównanie paczki do stałej długości, żeby długość nie zdradzała imienia.
function pad(str) {
  const bytes = Buffer.from(str, 'utf8');
  if (bytes.length > BUNDLE_SIZE) throw new Error('Paczka za długa');
  const out = new Uint8Array(BUNDLE_SIZE).fill(32);
  out.set(bytes, 0);
  return out;
}

function need(s, len) {
  if (typeof s !== 'string' || s.length > 400 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4 !== 0) throw apiError('bad');
  const bytes = fromB64(s);
  if (bytes.length !== len) throw apiError('bad');
  return bytes;
}

/**
 * dir:    folder z danymi (np. „dane”)
 * mailer: { send({ to, subject, text, html }) → Promise }
 * log:    funkcja do komunikatów dla właścicielki (bez danych tajnych)
 */
function createSanta({ dir, mailer, log = () => {} }) {
  const stateFile = path.join(dir, 'stan.json');
  const listDir = path.join(dir, 'listy');

  function load() {
    try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  function save(s) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = stateFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
    fs.renameSync(tmp, stateFile);
  }

  // Blokada: wszystkie zmiany danych idą po kolei, jedna po drugiej (odpowiednik LockService).
  let queue = Promise.resolve();
  function exclusive(fn) {
    const p = queue.then(fn);
    queue = p.catch(() => {});
    return p;
  }

  /* ---------- Przygotowanie ---------- */

  function setup(people) {
    if (load()) return false;
    if (!Array.isArray(people) || people.length !== N) throw new Error('Muszą być dokładnie 4 osoby.');
    const kp = nacl.box.keyPair();
    const state = {
      v: 1,
      stage: 'open',
      people: people.map((p) => ({ name: String(p.name), email: String(p.email) })),
      tokens: Array.from({ length: N }, () => Buffer.from(nacl.randomBytes(32)).toString('base64url')),
      serverPub: b64(kp.publicKey),
      serverSk: b64(kp.secretKey),
      persons: [null, null, null, null],
      sent: { invites: [null, null, null, null], results: [null, null, null, null] }, // adres strony, z którym mail wyszedł
      pageUrl: null
    };
    kp.secretKey.fill(0);
    fs.mkdirSync(listDir, { recursive: true, mode: 0o700 });
    save(state);
    return true;
  }

  function setPageUrl(url) {
    return exclusive(() => { const s = load(); s.pageUrl = url; save(s); });
  }

  /* ---------- API dla strony ---------- */

  function findToken(state, token) {
    if (!state || typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw apiError('invalid');
    const t = Buffer.from(token);
    let found = -1;
    state.tokens.forEach((x, i) => { if (crypto.timingSafeEqual(Buffer.from(x), t)) found = i; });
    if (found < 0) throw apiError('invalid');
    return found;
  }

  const readyCount = (s) => s.persons.filter(Boolean).length;

  // Zwraca odpowiedź JSON dla strony. Nigdy nie rzuca: błędy zamienia na { ok: false, error }.
  async function handle(req) {
    let drawnNow = false;
    let res;
    try {
      if (!req || typeof req !== 'object') throw apiError('bad');
      if (req.action === 'state') res = apiState(req);
      else if (req.action === 'file') res = apiFile(req);
      else if (req.action === 'submit') {
        validateSubmit(req);
        res = await exclusive(() => {
          const r = apiSubmit(req);
          drawnNow = r.drawn && !r.repeat;
          delete r.repeat;
          return r;
        });
      } else throw apiError('bad');
    } catch (e) {
      if (e && e.apiCode) return { ok: false, error: e.apiCode };
      log('Błąd serwera (' + String(req && req.action).slice(0, 10) + '): ' + (e && e.name));
      return { ok: false, error: 'server' };
    }
    // Maile dopiero na samym końcu, po zapisaniu wyniku i usunięciu kluczy.
    if (drawnNow) {
      log('Przyszła czwarta lista: losowanie gotowe, wysyłam maile z wynikiem…');
      sendMails('results').then((r) => log('Maile z wynikiem: wysłane ' + r.ok + ' z ' + r.total + (r.failed.length ? ', nie udało się do: ' + r.failed.join(', ') : '') + '.'));
    }
    return res;
  }

  function apiState(req) {
    const s = load();
    const idx = findToken(s, req.token);
    const p = s.persons[idx];
    const out = { ok: true, name: s.people[idx].name, total: N, ready: readyCount(s) };
    if (s.stage === 'drawn') Object.assign(out, { status: 'drawn', salt: p.salt, iter: p.iter, encSk: p.encSk, bundle: p.bundle });
    else if (p) out.status = 'submitted';
    else Object.assign(out, { status: 'open', serverPub: s.serverPub });
    return out;
  }

  function validateSubmit(req) {
    need(req.pub, 32); need(req.salt, 16); need(req.encSk, 24 + 16 + 32); need(req.encK, 32 + 24 + 16 + 32);
    if (req.iter !== PBKDF2_ITERATIONS) throw apiError('bad');
    if (typeof req.sid !== 'string' || !/^[A-Za-z0-9+/=]{16,64}$/.test(req.sid)) throw apiError('bad');
    if (typeof req.encList !== 'string' || req.encList.length < 64) throw apiError('bad');
    if (req.encList.length > MAX_LIST_B64) throw apiError('toolarge');
    if (req.encList.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(req.encList)) throw apiError('bad');
  }

  function apiSubmit(req) {
    const s = load();
    const idx = findToken(s, req.token);
    const sidHash = sha256hex(req.sid);
    const existing = s.persons[idx];
    if (existing) {
      // Ta sama wysyłka powtórzona po błędzie sieci: „ok” bez ponownego zapisu.
      if (existing.sidHash === sidHash) return { ok: true, ready: readyCount(s), total: N, drawn: s.stage === 'drawn', repeat: true };
      throw apiError('already');
    }
    if (s.stage !== 'open') throw apiError('already');

    // Czy klucz K da się otworzyć kluczem serwera? (Sprawdzamy, ale go nie zapisujemy.)
    const serverSk = fromB64(s.serverSk);
    const K = openFrom(fromB64(req.encK), serverSk);
    serverSk.fill(0);
    if (!K || K.length !== 32) throw apiError('bad');
    K.fill(0);

    const fileId = Buffer.from(nacl.randomBytes(16)).toString('hex');
    fs.mkdirSync(listDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(listDir, 'lista-' + fileId + '.txt'), req.encList, { mode: 0o600 });
    s.persons[idx] = { pub: req.pub, salt: req.salt, iter: PBKDF2_ITERATIONS, encSk: req.encSk, encK: req.encK, fileId, sidHash };
    let drawn = false;
    if (readyCount(s) === N) { draw(s); drawn = true; }
    save(s);
    return { ok: true, ready: readyCount(s), total: N, drawn };
  }

  function apiFile(req) {
    const s = load();
    findToken(s, req.token);
    if (s.stage !== 'drawn') throw apiError('notyet');
    if (typeof req.fileId !== 'string' || !/^[0-9a-f]{32}$/.test(req.fileId)) throw apiError('bad');
    let data;
    try { data = fs.readFileSync(path.join(listDir, 'lista-' + req.fileId + '.txt'), 'utf8'); } catch (e) { throw apiError('bad'); }
    return { ok: true, data };
  }

  /* ---------- Losowanie (tylko wewnątrz blokady, przy czwartej liście) ---------- */

  function draw(s) {
    if (s.stage !== 'open' || s.persons.some((p) => !p)) return;
    const serverSk = fromB64(s.serverSk);
    const perm = drawPermutation(N);
    const next = s.persons.map((giver, g) => {
      const target = s.persons[perm[g]];
      const K = openFrom(fromB64(target.encK), serverSk);
      if (!K) throw new Error('Nie można otworzyć klucza K');
      const plain = pad(JSON.stringify({ n: s.people[perm[g]].name, k: b64(K), f: target.fileId }));
      K.fill(0);
      const bundle = b64(sealTo(plain, fromB64(giver.pub)));
      plain.fill(0);
      // Zostaje tylko to, czego dana osoba potrzebuje do otwarcia swojej paczki.
      return { pub: giver.pub, salt: giver.salt, iter: giver.iter, encSk: giver.encSk, sidHash: giver.sidHash, bundle };
    });
    serverSk.fill(0);
    // Paczki i status „wylosowano” zapisują się razem z trwałym usunięciem klucza prywatnego serwera,
    // zaszyfrowanych kluczy K i powiązań osoba–plik (jeden zapis pliku stan.json).
    s.persons = next;
    s.stage = 'drawn';
    delete s.serverSk;
  }

  /* ---------- Maile ---------- */

  // Kto potrzebuje maila: nie dostał go jeszcze albo dostał ze starym adresem strony.
  function missing(s, kind) {
    const out = [];
    for (let i = 0; i < N; i++) {
      if (kind === 'invites' && (s.stage !== 'open' || s.persons[i])) continue;
      if (kind === 'results' && s.stage !== 'drawn') continue;
      if (s.sent[kind][i] !== s.pageUrl) out.push(i);
    }
    return out;
  }

  // Maile też po kolei: dwa jednoczesne wywołania nie wyślą nikomu tego samego dwa razy.
  let mailQueue = Promise.resolve();
  function sendMails(kind, onlyOld) {
    const p = mailQueue.then(() => sendMailsNow(kind, onlyOld));
    mailQueue = p.catch(() => {});
    return p;
  }

  // onlyOld: wyślij tylko do osób, które już dostały maila ze starym adresem (po zmianie adresu tunelu).
  async function sendMailsNow(kind, onlyOld) {
    const s = load();
    if (!s.pageUrl) return { ok: 0, total: 0, failed: [] };
    let todo = missing(s, kind);
    if (onlyOld) todo = todo.filter((i) => s.sent[kind][i]);
    let ok = 0;
    const failed = [];
    for (const i of todo) {
      const person = s.people[i];
      const link = s.pageUrl + '#t=' + s.tokens[i];
      const isNewLink = !!s.sent[kind][i];
      const mail = kind === 'invites' ? poczta.invite(person.name, link, isNewLink) : poczta.result(person.name, link, isNewLink);
      let sentOk = false;
      try {
        await mailer.send({ to: person.email, subject: mail.subject, text: mail.text, html: mail.html });
        sentOk = true;
        ok++;
      } catch (e) {
        failed.push(person.name);
      }
      if (sentOk) {
        const url = s.pageUrl;
        await exclusive(() => { const f = load(); f.sent[kind][i] = url; save(f); });
      }
    }
    return { ok, total: todo.length, failed };
  }

  // Po zmianie adresu: nowe linki dla osób, które mają stare.
  async function resendChangedLinks() {
    const s = load();
    return sendMails(s.stage === 'drawn' ? 'results' : 'invites', true);
  }

  function status() {
    const s = load();
    if (!s) return ['Brak danych.'];
    const names = (arr) => (arr.length ? arr.map((i) => s.people[i].name).join(', ') : 'nikogo');
    const lines = [
      'Gotowe listy: ' + readyCount(s) + ' z ' + N,
      'Losowanie: ' + (s.stage === 'drawn' ? 'TAK, już się odbyło' : 'jeszcze nie')
    ];
    if (s.stage === 'open') lines.push('Zaproszenia: brakuje do ' + names(missing(s, 'invites')));
    else lines.push('Maile z wynikiem: brakuje do ' + names(missing(s, 'results')));
    lines.push('Adres strony: ' + (s.pageUrl || 'brak (tunel nie działa)'));
    return lines;
  }

  return { setup, setPageUrl, handle, sendMails, resendChangedLinks, status, load, exclusive };
}

module.exports = { createSanta, drawPermutation, randomInt, N, PBKDF2_ITERATIONS, BUNDLE_SIZE, MAX_LIST_B64 };
