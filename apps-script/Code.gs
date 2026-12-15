/**
 * TAJNY SANTA: serwer (Google Apps Script)
 *
 * Funkcje do uruchamiania z edytora (wybierz nazwę na górze i kliknij „Uruchom”):
 *   setup()         – przygotowanie: klucze, tokeny, folder na Dysku. Nie nadpisuje istniejących danych.
 *   sendInvites()   – wysyła zaproszenia (tylko te, które jeszcze nie wyszły).
 *   status()        – pokazuje: ile list jest gotowych, czy było losowanie, czy maile wyszły.
 *   resendEmails()  – wysyła maile, których nie udało się wysłać. Nie losuje ponownie.
 *   resetAll()      – kasuje wszystko. Trzeba ją uruchomić DWA RAZY w ciągu 2 minut.
 *
 * Wynik losowania nigdzie nie jest zapisany w jawnej postaci. Nie dodawaj tu żadnych
 * Logger.log / console.log z treścią list, kluczami ani wynikiem.
 */

// ===== USTAWIENIA: tu wpisz prawdziwe adresy, ale TYLKO w edytorze Apps Script, nie w repozytorium =====
var CONFIG = {
  // Adres strony na GitHub Pages (z ukośnikiem na końcu).
  PAGE_URL: 'https://oleksandranochovna.github.io/tajny-santa/',
  // Dokładnie 4 osoby.
  PEOPLE: [
    { name: 'Sewa',    email: 'sewa@example.com' },
    { name: 'Sasza',   email: 'sasza@example.com' },
    { name: 'Lidia',   email: 'lidia@example.com' },
    { name: 'Vitalij', email: 'vitalij@example.com' }
  ],
  // Podpis nadawcy w mailach.
  SENDER_NAME: 'Tajny Santa'
};
// ===== Koniec ustawień =====

var PBKDF2_ITERATIONS = 600000;
var BUNDLE_SIZE = 512;                 // stała długość paczki z wynikiem (taka sama jak w js/santa.js)
var MAX_LIST_B64 = 9 * 1024 * 1024;    // limit rozmiaru zaszyfrowanej listy (taki sam jak w js/santa.js)
var MAX_PEOPLE = 4;

/* =====================================================================
 * FUNKCJE DLA CIEBIE
 * ===================================================================== */

/** Przygotowanie: tworzy klucz serwera, 4 tokeny i folder na Dysku. Nie nadpisuje istniejących danych. */
function setup() {
  var lock = lock_();
  try {
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty('state')) {
      log_('Dane już istnieją, nic nie zmieniłem. Jeśli chcesz zacząć od nowa, uruchom resetAll().');
      return;
    }
    var people = checkConfig_();
    installPrng_();
    var kp = nacl.box.keyPair();
    var tokens = [];
    for (var i = 0; i < MAX_PEOPLE; i++) tokens.push(b64url_(nacl.randomBytes(32)));
    var folder = DriveApp.createFolder('Tajny Santa – zaszyfrowane listy');
    var state = {
      v: 1,
      stage: 'open',
      pageUrl: normalizePageUrl_(CONFIG.PAGE_URL),
      people: people,
      folderId: folder.getId(),
      serverPub: b64_(kp.publicKey),
      invites: [false, false, false, false],
      results: [false, false, false, false]
    };
    var all = {};
    all.state = JSON.stringify(state);
    all.tokens = JSON.stringify(tokens);
    all.serverSk = b64_(kp.secretKey);
    props.setProperties(all);
    kp.secretKey.fill(0);
    log_('Gotowe! Przygotowałem tokeny dla: ' + people.map(function (p) { return p.name; }).join(', ') +
         '. Teraz uruchom sendInvites().');
  } finally {
    lock.releaseLock();
  }
}

/** Wysyła zaproszenia do osób, które jeszcze ich nie dostały. */
function sendInvites() {
  var state = getState_();
  if (!state) { log_('Najpierw uruchom setup().'); return; }
  if (state.stage === 'drawn') { log_('Losowanie już się odbyło, zaproszenia nie są potrzebne.'); return; }
  var r = sendMails_('invites');
  log_('Zaproszenia wysłane: ' + r.ok + ' z ' + MAX_PEOPLE + '.' + (r.failed.length ? ' Nie udało się do: ' + r.failed.join(', ') + '. Uruchom resendEmails().' : ''));
}

/** Pokazuje stan: liczbę gotowych list, czy było losowanie i czy maile wyszły. Bez treści i bez wyników. */
function status() {
  var state = getState_();
  if (!state) { log_('Brak danych. Uruchom setup().'); return; }
  var ready = countReady_();
  var missing = function (arr) {
    var out = [];
    for (var i = 0; i < MAX_PEOPLE; i++) if (!arr[i]) out.push(state.people[i].name);
    return out.length ? out.join(', ') : 'nikogo';
  };
  log_('Gotowe listy: ' + ready + ' z ' + MAX_PEOPLE);
  log_('Losowanie: ' + (state.stage === 'drawn' ? 'TAK, już się odbyło' : 'jeszcze nie'));
  log_('Zaproszenia: brakuje do ' + missing(state.invites));
  if (state.stage === 'drawn') log_('Maile z wynikiem: brakuje do ' + missing(state.results));
  log_('Pozostały dzienny limit maili: ' + MailApp.getRemainingDailyQuota());
}

/** Wysyła brakujące maile (zaproszenia przed losowaniem, wyniki po losowaniu). Nigdy nie losuje ponownie. */
function resendEmails() {
  var state = getState_();
  if (!state) { log_('Najpierw uruchom setup().'); return; }
  var kind = state.stage === 'drawn' ? 'results' : 'invites';
  var before = state[kind].filter(function (x) { return !x; }).length;
  if (!before) {
    log_('Wszystkie maile (' + (kind === 'results' ? 'z wynikiem' : 'zaproszenia') +
         ') już wyszły. Jeśli ktoś ich nie widzi, niech sprawdzi folder Spam i czy adres w CONFIG jest poprawny.');
    return;
  }
  var r = sendMails_(kind);
  log_('Wysłane teraz: ' + r.ok + '.' + (r.failed.length ? ' Nadal się nie udało do: ' + r.failed.join(', ') + '.' : ' Wszystko wyszło.'));
}

/** Kasuje WSZYSTKO (klucze, tokeny, listy, wynik). Zabezpieczenie: uruchom DWA RAZY w ciągu 2 minut. */
function resetAll() {
  var props = PropertiesService.getScriptProperties();
  var armed = Number(props.getProperty('resetArmedAt') || 0);
  var now = Date.now();
  if (!armed || now - armed > 2 * 60 * 1000) {
    props.setProperty('resetArmedAt', String(now));
    log_('UWAGA: to skasuje wszystkie listy i wynik losowania, bez możliwości odzyskania. ' +
         'Jeśli na pewno tego chcesz, uruchom resetAll() jeszcze raz w ciągu 2 minut.');
    return;
  }
  var lock = lock_();
  try {
    var state = getState_();
    if (state && state.folderId) {
      try { DriveApp.getFolderById(state.folderId).setTrashed(true); } catch (e) { /* folder już usunięty */ }
    }
    props.deleteAllProperties();
    log_('Wszystko skasowane. Folder z zaszyfrowanymi listami jest w Koszu na Dysku Google. ' +
         'Możesz teraz wpisać adresy w CONFIG i uruchomić setup().');
  } finally {
    lock.releaseLock();
  }
}

/* =====================================================================
 * STRONA → SERWER
 * ===================================================================== */

/** Sprawdzenie, czy aplikacja działa (otwórz adres aplikacji w przeglądarce). */
function doGet() {
  return ContentService.createTextOutput('Tajny Santa: serwer działa.');
}

/** Zapytania ze strony. Zawsze odpowiada JSON-em. */
function doPost(e) {
  var req;
  try {
    req = JSON.parse(e && e.postData && e.postData.contents || '');
  } catch (x) {
    return json_({ ok: false, error: 'bad' });
  }
  if (!req || typeof req !== 'object') return json_({ ok: false, error: 'bad' });
  try {
    if (req.action === 'state') return json_(apiState_(req));
    if (req.action === 'submit') return json_(apiSubmit_(req));
    if (req.action === 'file') return json_(apiFile_(req));
    return json_({ ok: false, error: 'bad' });
  } catch (x) {
    if (x && x.apiCode) return json_({ ok: false, error: x.apiCode });
    // Do logu tylko rodzaj błędu, bez szczegółów i bez danych.
    console.error('Błąd serwera w akcji ' + String(req.action).slice(0, 10) + ': ' + (x && x.name));
    return json_({ ok: false, error: 'server' });
  }
}

function apiState_(req) {
  var idx = findToken_(req.token);
  var state = getState_();
  var p = getPerson_(idx);
  var out = { ok: true, name: state.people[idx].name, total: MAX_PEOPLE, ready: countReady_() };
  if (state.stage === 'drawn') {
    out.status = 'drawn';
    out.salt = p.salt;
    out.iter = p.iter;
    out.encSk = p.encSk;
    out.bundle = p.bundle;
  } else if (p) {
    out.status = 'submitted';
  } else {
    out.status = 'open';
    out.serverPub = state.serverPub;
  }
  return out;
}

function apiSubmit_(req) {
  var idx = findToken_(req.token);
  // Sprawdzenie danych, zanim cokolwiek zapiszemy.
  var pub = need_(req.pub, 32, 32);
  var salt = need_(req.salt, 16, 16);
  var encSk = need_(req.encSk, 24 + 16 + 32, 24 + 16 + 32);
  var encK = need_(req.encK, 32 + 24 + 16 + 32, 32 + 24 + 16 + 32);
  if (req.iter !== PBKDF2_ITERATIONS) throw apiError_('bad');
  if (typeof req.sid !== 'string' || !/^[A-Za-z0-9+\/=]{16,64}$/.test(req.sid)) throw apiError_('bad');
  if (typeof req.encList !== 'string' || req.encList.length < 64) throw apiError_('bad');
  if (req.encList.length > MAX_LIST_B64) throw apiError_('toolarge');
  if (req.encList.length % 4 !== 0 || !/^[A-Za-z0-9+\/]*={0,2}$/.test(req.encList)) throw apiError_('bad');
  var sidHash = sha256hex_(req.sid);

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw apiError_('busy');
  var drawnNow = false;
  var result;
  try {
    var state = getState_();
    var existing = getPerson_(idx);
    if (existing) {
      // Ta sama wysyłka powtórzona po błędzie sieci: odpowiadamy „ok” bez ponownego zapisu.
      if (existing.sidHash === sidHash) {
        return { ok: true, ready: countReady_(), total: MAX_PEOPLE, drawn: state.stage === 'drawn' };
      }
      throw apiError_('already');
    }
    if (state.stage !== 'open') throw apiError_('already');

    // Czy klucz K da się otworzyć kluczem serwera? (Sprawdzamy, ale nigdzie go nie zapisujemy.)
    installPrng_();
    var serverSk = fromB64_(PropertiesService.getScriptProperties().getProperty('serverSk') || '');
    var K = openFrom_(encK, serverSk);
    serverSk.fill(0);
    if (!K || K.length !== 32) throw apiError_('bad');
    K.fill(0);

    var file = DriveApp.getFolderById(state.folderId)
      .createFile(Utilities.newBlob(req.encList, 'text/plain', 'lista-' + hex_(nacl.randomBytes(8)) + '.txt'));
    var person = {
      pub: b64_(pub), salt: b64_(salt), iter: PBKDF2_ITERATIONS, encSk: b64_(encSk),
      encK: b64_(encK), fileId: file.getId(), sidHash: sidHash
    };
    PropertiesService.getScriptProperties().setProperty('p' + idx, JSON.stringify(person));

    var ready = countReady_();
    if (ready === MAX_PEOPLE && state.stage === 'open') {
      draw_();
      drawnNow = true;
    }
    result = { ok: true, ready: ready, total: MAX_PEOPLE, drawn: drawnNow };
  } finally {
    lock.releaseLock();
  }
  // Maile dopiero na samym końcu, po zapisaniu wyniku i usunięciu kluczy.
  if (drawnNow) {
    try { sendMails_('results'); } catch (x) { console.error('Wysyłka maili z wynikiem nie powiodła się: ' + (x && x.name)); }
  }
  return result;
}

function apiFile_(req) {
  findToken_(req.token);
  var state = getState_();
  if (state.stage !== 'drawn') throw apiError_('notyet');
  if (typeof req.fileId !== 'string' || !/^[A-Za-z0-9_\-]{10,100}$/.test(req.fileId)) throw apiError_('bad');
  var file;
  try { file = DriveApp.getFileById(req.fileId); } catch (x) { throw apiError_('bad'); }
  var parents = file.getParents();
  var inFolder = false;
  while (parents.hasNext()) if (parents.next().getId() === state.folderId) inFolder = true;
  if (!inFolder) throw apiError_('bad');
  return { ok: true, data: file.getBlob().getDataAsString() };
}

/* =====================================================================
 * LOSOWANIE (wywoływane tylko wewnątrz blokady, przy czwartej liście)
 * ===================================================================== */

function draw_() {
  var props = PropertiesService.getScriptProperties();
  var state = getState_();
  if (state.stage !== 'open') return;
  var persons = [];
  for (var i = 0; i < MAX_PEOPLE; i++) {
    persons.push(getPerson_(i));
    if (!persons[i]) return;
  }
  installPrng_();
  var serverSk = fromB64_(props.getProperty('serverSk') || '');
  var perm = drawPermutation_(MAX_PEOPLE);

  var updates = {};
  for (var giver = 0; giver < MAX_PEOPLE; giver++) {
    var target = perm[giver];
    var K = openFrom_(fromB64_(persons[target].encK), serverSk);
    if (!K) throw new Error('Nie można otworzyć klucza K');
    var plain = pad_(JSON.stringify({ n: state.people[target].name, k: b64_(K), f: persons[target].fileId }));
    K.fill(0);
    var bundle = sealTo_(plain, fromB64_(persons[giver].pub));
    plain.fill(0);
    updates['p' + giver] = JSON.stringify({
      pub: persons[giver].pub, salt: persons[giver].salt, iter: persons[giver].iter,
      encSk: persons[giver].encSk, sidHash: persons[giver].sidHash, bundle: b64_(bundle)
    });
  }
  serverSk.fill(0);
  perm = null;
  state.stage = 'drawn';
  updates.state = JSON.stringify(state);
  // 1) zapis paczek i statusu „wylosowano”, 2) trwałe usunięcie klucza prywatnego serwera.
  //    Zaszyfrowane klucze K i powiązania osoba–plik znikają razem z nadpisaniem p0..p3 powyżej.
  props.setProperties(updates);
  props.deleteProperty('serverSk');
}

/** Losowa permutacja bez osób, które trafiły na siebie. Fisher-Yates; przy trafieniu na siebie losujemy całość od nowa. */
function drawPermutation_(n) {
  for (;;) {
    var p = [];
    for (var i = 0; i < n; i++) p.push(i);
    for (var j = n - 1; j > 0; j--) {
      var r = randomInt_(j + 1);
      var t = p[j]; p[j] = p[r]; p[r] = t;
    }
    var ok = true;
    for (var k = 0; k < n; k++) if (p[k] === k) ok = false;
    if (ok) return p;
  }
}

/** Liczba losowa 0..max-1 bez „modulo bias” (odrzucamy bajty spoza pełnych przedziałów). */
function randomInt_(max) {
  var limit = 256 - (256 % max);
  for (;;) {
    var b = nacl.randomBytes(1)[0];
    if (b < limit) return b % max;
  }
}

/* =====================================================================
 * MAILE
 * ===================================================================== */

function sendMails_(kind) {
  var state = getState_();
  var tokens = JSON.parse(PropertiesService.getScriptProperties().getProperty('tokens'));
  var ok = 0, failed = [];
  for (var i = 0; i < MAX_PEOPLE; i++) {
    if (state[kind][i]) continue;
    var person = state.people[i];
    var link = state.pageUrl + '#t=' + tokens[i];
    var mail = kind === 'invites' ? inviteMail_(person.name, link) : resultMail_(person.name, link);
    var sent = false;
    try {
      MailApp.sendEmail({ to: person.email, subject: mail.subject, body: mail.text, htmlBody: mail.html, name: CONFIG.SENDER_NAME });
      sent = true;
      ok++;
    } catch (x) {
      failed.push(person.name);
    }
    // Zapisujemy po każdym mailu, żeby resendEmails() wiedziało, czego brakuje.
    var lock = lock_();
    try {
      var fresh = getState_();
      fresh[kind][i] = sent;
      PropertiesService.getScriptProperties().setProperty('state', JSON.stringify(fresh));
    } finally {
      lock.releaseLock();
    }
  }
  return { ok: ok, failed: failed };
}

function inviteMail_(name, link) {
  return {
    subject: 'Tajny Santa: wpisz swoją wish listę',
    text: 'Cześć, ' + name + '!\n\n' +
      'Losujemy prezenty w rodzinie. Otwórz swój osobisty link i wpisz wish listę: ' +
      'co chcesz dostać, linki i zdjęcia.\n\n' + link + '\n\n' +
      'Listę wysyła się tylko raz. Po wysłaniu nie da się jej zmienić.\n' +
      'Ten link jest tylko dla Ciebie. Nie przesyłaj go nikomu.\n\n' +
      'Gdy wszyscy wyślą listy, dostaniesz drugiego maila z wynikiem losowania.',
    html: mailHtml_('Cześć, ' + name + '!',
      ['Losujemy prezenty w rodzinie. Otwórz swój osobisty link i wpisz wish listę: co chcesz dostać, linki i zdjęcia.'],
      'Wpisz swoją wish listę', link,
      ['Listę wysyła się tylko raz. Po wysłaniu nie da się jej zmienić.',
       'Ten link jest tylko dla Ciebie. Nie przesyłaj go nikomu.',
       'Gdy wszyscy wyślą listy, dostaniesz drugiego maila z wynikiem losowania.'])
  };
}

// Uwaga: w tym mailu NIE MOŻE być imienia wylosowanej osoby.
function resultMail_(name, link) {
  return {
    subject: 'Tajny Santa: losowanie gotowe!',
    text: 'Cześć, ' + name + '!\n\n' +
      'Wszyscy wysłali listy. Kliknij, wpisz swoje hasło i zobacz, komu przygotowujesz prezent.\n\n' +
      link + '\n\nNikomu nie mów, kogo masz!',
    html: mailHtml_('Cześć, ' + name + '!',
      ['Wszyscy wysłali listy. Kliknij, wpisz swoje hasło i zobacz, komu przygotowujesz prezent.'],
      'Zobacz wynik', link, ['Nikomu nie mów, kogo masz!'])
  };
}

function mailHtml_(title, paras, buttonText, link, notes) {
  var e = escapeHtml_;
  var p = function (t, color, size) {
    return '<p style="margin:0 0 14px;font-family:Helvetica,Arial,sans-serif;font-size:' + size + 'px;line-height:1.6;color:' + color + ';">' + e(t) + '</p>';
  };
  return '<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"></head>' +
    '<body style="margin:0;padding:0;background:#1D221C;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#1D221C;"><tr><td align="center" style="padding:28px 12px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#2B3328;border:1px solid #67736C;border-radius:6px;">' +
    '<tr><td style="padding:30px 24px 26px;">' +
    '<p style="margin:0 0 18px;text-align:center;font-family:Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:4px;text-transform:uppercase;color:#C2B49C;">Tajny Santa</p>' +
    '<p style="margin:0 0 6px;text-align:center;font-family:Georgia,\'Times New Roman\',serif;font-size:13px;letter-spacing:6px;color:#C2B49C;">✕ ✕ ✕</p>' +
    '<h1 style="margin:0 0 18px;text-align:center;font-family:Georgia,\'Times New Roman\',serif;font-weight:normal;font-size:30px;line-height:1.2;color:#E2E2D8;">' + e(title) + '</h1>' +
    paras.map(function (t) { return p(t, '#E2E2D8', 16); }).join('') +
    '<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:22px auto;"><tr>' +
    '<td style="background:#5F6239;border:1px solid #C2B49C;border-radius:999px;">' +
    '<a href="' + e(link) + '" style="display:inline-block;padding:14px 30px;font-family:Helvetica,Arial,sans-serif;font-size:16px;font-weight:bold;color:#E2E2D8;text-decoration:none;">' + e(buttonText) + '</a>' +
    '</td></tr></table>' +
    notes.map(function (t) { return p(t, '#A3A58B', 14); }).join('') +
    '</td></tr></table></td></tr></table></body></html>';
}

function escapeHtml_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* =====================================================================
 * POMOCNICZE
 * ===================================================================== */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function apiError_(code) { var e = new Error(code); e.apiCode = code; return e; }

function log_(msg) { Logger.log(msg); }

function lock_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  return lock;
}

function getState_() {
  var s = PropertiesService.getScriptProperties().getProperty('state');
  return s ? JSON.parse(s) : null;
}

function getPerson_(idx) {
  var s = PropertiesService.getScriptProperties().getProperty('p' + idx);
  return s ? JSON.parse(s) : null;
}

function countReady_() {
  var n = 0;
  for (var i = 0; i < MAX_PEOPLE; i++) if (PropertiesService.getScriptProperties().getProperty('p' + i)) n++;
  return n;
}

function findToken_(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_\-]{43}$/.test(token)) throw apiError_('invalid');
  var raw = PropertiesService.getScriptProperties().getProperty('tokens');
  if (!raw || !getState_()) throw apiError_('invalid');
  var tokens = JSON.parse(raw);
  var found = -1;
  for (var i = 0; i < tokens.length; i++) {
    // porównanie bez wczesnego wyjścia
    var a = tokens[i], diff = a.length ^ token.length;
    for (var j = 0; j < a.length && j < token.length; j++) diff |= a.charCodeAt(j) ^ token.charCodeAt(j);
    if (diff === 0) found = i;
  }
  if (found < 0) throw apiError_('invalid');
  return found;
}

function need_(b64, minLen, maxLen) {
  if (typeof b64 !== 'string' || b64.length > 400 || !/^[A-Za-z0-9+\/]*={0,2}$/.test(b64)) throw apiError_('bad');
  var bytes;
  try { bytes = fromB64_(b64); } catch (x) { throw apiError_('bad'); }
  if (bytes.length < minLen || bytes.length > maxLen) throw apiError_('bad');
  return bytes;
}

function checkConfig_() {
  var people = CONFIG.PEOPLE;
  if (!people || people.length !== MAX_PEOPLE) throw new Error('W CONFIG.PEOPLE muszą być dokładnie 4 osoby.');
  var seen = {};
  return people.map(function (p) {
    var name = String(p.name || '').trim(), email = String(p.email || '').trim();
    if (!name || name.length > 40) throw new Error('Każda osoba w CONFIG musi mieć imię (do 40 znaków).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Zły adres e-mail przy imieniu ' + name + '.');
    if (seen[name.toLowerCase()]) throw new Error('Imiona w CONFIG muszą być różne.');
    seen[name.toLowerCase()] = true;
    return { name: name, email: email };
  });
}

function normalizePageUrl_(url) {
  url = String(url || '').trim();
  if (!/^https:\/\/[^\s#?]+$/.test(url)) throw new Error('CONFIG.PAGE_URL musi zaczynać się od https:// (adres strony na GitHub Pages).');
  if (url.indexOf('TWOJ-LOGIN') !== -1) throw new Error('Wpisz w CONFIG.PAGE_URL prawdziwy adres strony.');
  return url.charAt(url.length - 1) === '/' ? url : url + '/';
}

// Wyrównanie paczki do stałej długości, żeby długość nie zdradzała imienia.
function pad_(str) {
  var bytes = utf8_(str);
  if (bytes.length > BUNDLE_SIZE) throw new Error('Paczka za długa');
  var out = new Uint8Array(BUNDLE_SIZE);
  out.fill(32); // spacje
  out.set(bytes, 0);
  return out;
}

// Szyfrowanie dla klucza publicznego: jednorazowa para kluczy (32 B) + nonce (24 B) + box.
function sealTo_(msg, publicKey) {
  var eph = nacl.box.keyPair();
  var nonce = nacl.randomBytes(24);
  var box = nacl.box(msg, nonce, publicKey, eph.secretKey);
  eph.secretKey.fill(0);
  var out = new Uint8Array(32 + 24 + box.length);
  out.set(eph.publicKey, 0); out.set(nonce, 32); out.set(box, 56);
  return out;
}

function openFrom_(box, secretKey) {
  if (!box || box.length < 32 + 24 + 16 || !secretKey || secretKey.length !== 32) return null;
  return nacl.box.open(box.subarray(56), box.subarray(32, 56), box.subarray(0, 32), secretKey);
}

/**
 * Apps Script nie ma crypto.getRandomValues. Generator: SHA-256 z licznika, poprzedniego stanu
 * i 4 losowych UUID (Utilities.getUuid korzysta z bezpiecznego generatora Javy). Bez Math.random().
 */
var prngInstalled_ = false;
function installPrng_() {
  if (prngInstalled_) return;
  var counter = 0;
  var prev = '';
  nacl.setPRNG(function (x, n) {
    var filled = 0;
    while (filled < n) {
      var seed = [prev, String(counter++), Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid()].join('|');
      var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed, Utilities.Charset.UTF_8);
      var h = '';
      for (var i = 0; i < d.length; i++) h += ((d[i] & 0xff) + 0x100).toString(16).slice(1);
      prev = h;
      // Druga połowa wyjścia idzie do następnego stanu, pierwsza do wyniku.
      var out = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'out|' + h, Utilities.Charset.UTF_8);
      for (var k = 0; k < out.length && filled < n; k++) x[filled++] = out[k] & 0xff;
    }
  });
  prngInstalled_ = true;
}

function sha256hex_(s) {
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  var h = '';
  for (var i = 0; i < d.length; i++) h += ((d[i] & 0xff) + 0x100).toString(16).slice(1);
  return h;
}

function hex_(bytes) {
  var h = '';
  for (var i = 0; i < bytes.length; i++) h += (bytes[i] + 0x100).toString(16).slice(1);
  return h;
}

function utf8_(str) {
  var out = [];
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      var c2 = str.charCodeAt(i + 1);
      if (c2 >= 0xdc00 && c2 <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00); i++; }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return new Uint8Array(out);
}

var B64_ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function b64_(bytes) {
  var s = '';
  for (var i = 0; i < bytes.length; i += 3) {
    var a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    var n = (a << 16) | (b << 8) | c;
    s += B64_.charAt(n >> 18) + B64_.charAt((n >> 12) & 63) +
      (i + 1 < bytes.length ? B64_.charAt((n >> 6) & 63) : '=') +
      (i + 2 < bytes.length ? B64_.charAt(n & 63) : '=');
  }
  return s;
}

function b64url_(bytes) {
  return b64_(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64_(s) {
  s = String(s).replace(/=+$/, '');
  if (/[^A-Za-z0-9+\/]/.test(s) || s.length % 4 === 1) throw new Error('base64');
  var out = new Uint8Array(Math.floor(s.length * 3 / 4));
  var o = 0, buf = 0, bits = 0;
  for (var i = 0; i < s.length; i++) {
    buf = (buf << 6) | B64_.indexOf(s.charAt(i));
    bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 0xff; }
  }
  return out;
}
