/* Tajny Santa: główny program. Uruchom: npm start
 * Nie zamykaj okna, dopóki wszyscy nie zobaczą wyników. */
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'dane');
const SETTINGS = path.join(ROOT, 'ustawienia.json');
const RUNNING = path.join(DATA, 'serwer-dziala.pid');
const IMIONA = ['Sewa', 'Sasza', 'Lidia', 'Vitalij'];

const major = Number(process.versions.node.split('.')[0]);
if (major < 20) {
  console.log('Potrzebny jest Node.js w wersji 20 lub nowszej (masz ' + process.versions.node + '). Pobierz go z https://nodejs.org');
  process.exit(1);
}
let nodemailerOk = true;
try { require.resolve('nodemailer'); } catch (e) { nodemailerOk = false; }
if (!nodemailerOk) {
  console.log('Brakuje biblioteki do maili. Wpisz najpierw:  npm install');
  process.exit(1);
}

const { createSanta } = require('./rdzen');
const { createApp } = require('./aplikacja');
const { gmailMailer } = require('./poczta');
const { ensureCloudflared, startTunnel } = require('./tunel');

const time = () => new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
const log = (m) => console.log('[' + time() + '] ' + m);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
// Odpowiedzi czekają w kolejce, więc nic nie ginie, nawet gdy ktoś wklei kilka linijek naraz.
const lines = [], waiters = [];
let menuHandler = null;
rl.on('line', (l) => { if (waiters.length) waiters.shift()(l); else if (menuHandler) menuHandler(l); else lines.push(l); });
rl.on('close', () => { while (waiters.length) waiters.shift()(''); });
const ask = (q) => { process.stdout.write(q); return new Promise((r) => (lines.length ? r(lines.shift()) : waiters.push(r))).then((a) => String(a).trim()); };
const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

async function loadSettings() {
  if (fs.existsSync(SETTINGS)) {
    const s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
    return s;
  }
  console.log('\nPierwsze uruchomienie: potrzebuję kilku informacji. Zapiszę je tylko na tym komputerze (plik ustawienia.json).\n');
  let gmail = '';
  while (!isEmail(gmail) || !/@(gmail|googlemail)\.com$/i.test(gmail)) gmail = await ask('Twój adres Gmail (z niego pójdą maile): ');
  console.log('\nHasło aplikacji to 16 liter z https://myaccount.google.com/apppasswords (instrukcja w README, punkt 2).');
  console.log('To NIE jest Twoje zwykłe hasło do Gmaila.');
  let pass = '';
  while (pass.replace(/\s+/g, '').length !== 16) pass = await ask('Hasło aplikacji (16 liter, spacje mogą zostać): ');
  console.log('\nTeraz adresy e-mail uczestników. Na próbę możesz wpisać swoje aliasy, np. ' + gmail.replace('@', '+sewa@') + '\n');
  const osoby = [];
  for (const imie of IMIONA) {
    let email = '';
    while (!isEmail(email)) email = await ask('Adres e-mail: ' + imie + ': ');
    osoby.push({ imie, email });
  }
  const s = { gmail, hasloAplikacji: pass.replace(/\s+/g, ''), osoby, port: 8730 };
  fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2), { mode: 0o600 });
  console.log('\nZapisane w ustawienia.json.\n');
  return s;
}

function alreadyRunning() {
  try {
    const pid = Number(fs.readFileSync(RUNNING, 'utf8'));
    if (pid && pid !== process.pid) { process.kill(pid, 0); return true; }
  } catch (e) { /* nie działa */ }
  return false;
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const tryPort = (p, left) => {
      server.once('error', (e) => {
        if (e.code === 'EADDRINUSE' && left > 0) tryPort(p + 1, left - 1);
        else reject(e);
      });
      server.listen(p, '127.0.0.1', () => resolve(p));
    };
    tryPort(port, 20);
  });
}

function menu() {
  console.log('\n  Wpisz literę i naciśnij Enter:');
  console.log('    z – wyślij zaproszenia (tylko tym, którzy jeszcze ich nie dostali)');
  console.log('    s – pokaż stan (ile list gotowych, czy było losowanie, czy maile wyszły)');
  console.log('    w – wyślij ponownie brakujące maile (bez ponownego losowania)');
  console.log('    k – zakończ (strona przestanie działać)\n');
}

async function main() {
  console.log('\n=== Tajny Santa ===');
  if (alreadyRunning()) {
    console.log('Program już działa w innym oknie. Użyj tamtego okna.');
    process.exit(1);
  }
  const st = await loadSettings();
  const people = st.osoby.map((o) => ({ name: o.imie, email: o.email }));

  const mailer = gmailMailer(st.gmail, st.hasloAplikacji);
  log('Sprawdzam połączenie z Gmailem…');
  try {
    await mailer.verify();
    log('Gmail: połączenie działa ✓');
  } catch (e) {
    log('Gmail nie przyjął logowania (' + (e.code || e.message) + ').');
    console.log('  Sprawdź adres i hasło aplikacji w pliku ustawienia.json (albo usuń ten plik i uruchom npm start jeszcze raz).');
    console.log('  Hasło aplikacji tworzy się na https://myaccount.google.com/apppasswords');
    process.exit(1);
  }

  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const santa = createSanta({ dir: DATA, mailer, log });
  if (santa.setup(people)) {
    log('Przygotowano nowe losowanie dla: ' + IMIONA.join(', ') + '.');
  } else {
    const saved = santa.load().people;
    if (saved.some((p, i) => p.email !== people[i].email)) {
      log('UWAGA: adresy w ustawienia.json różnią się od tych z początku losowania. Używam tych z początku losowania.');
      log('Żeby zacząć od nowa z nowymi adresami: zakończ (k) i wpisz  npm run reset');
    }
  }
  fs.writeFileSync(RUNNING, String(process.pid));

  const server = createApp(santa);
  const port = await listen(server, st.port || 8730);

  // Mac: nie usypiaj komputera, dopóki program działa.
  let caffeinate = null;
  if (process.platform === 'darwin') {
    try { caffeinate = spawn('caffeinate', ['-dims', '-w', String(process.pid)], { stdio: 'ignore' }); } catch (e) { /* */ }
  }

  let tunnel = null;
  try {
    const bin = await ensureCloudflared(log);
    log('Uruchamiam tunel…');
    tunnel = startTunnel(bin, port, {
      log,
      onUrl: async (url) => {
        await santa.setPageUrl(url);
        console.log('\n  ✓ Strona działa pod adresem: ' + url);
        console.log('    (sam adres bez osobistego linku pokaże „Ten link nie działa”, tak ma być)');
        const r = await santa.resendChangedLinks();
        if (r.total) log('Adres się zmienił, więc wysłano nowe linki: ' + r.ok + ' z ' + r.total + (r.failed.length ? ' (nie udało się do: ' + r.failed.join(', ') + ')' : '') + '.');
        menu();
      }
    });
  } catch (e) {
    log('Problem z tunelem: ' + e.message);
    log('Strona działa tylko na tym komputerze: http://127.0.0.1:' + port + '/');
  }

  async function stop() {
    log('Kończę…');
    if (tunnel) tunnel.stop();
    if (caffeinate) caffeinate.kill();
    server.close();
    try { fs.unlinkSync(RUNNING); } catch (e) { /* */ }
    rl.close();
    process.exit(0);
  }
  process.on('SIGINT', stop);

  menuHandler = async (line) => {
    const c = line.trim().toLowerCase();
    const s = santa.load();
    if (c === 'z') {
      if (!s.pageUrl) { log('Poczekaj, aż pojawi się adres strony.'); return; }
      if (s.stage === 'drawn') { log('Losowanie już się odbyło, zaproszenia nie są potrzebne.'); return; }
      log('Wysyłam zaproszenia…');
      const r = await santa.sendMails('invites');
      log(r.total ? 'Zaproszenia wysłane: ' + r.ok + ' z ' + r.total + '.' + (r.failed.length ? ' Nie udało się do: ' + r.failed.join(', ') + '. Spróbuj „w”.' : '') : 'Wszystkie potrzebne zaproszenia już wyszły.');
    } else if (c === 's') {
      santa.status().forEach((l) => console.log('  ' + l));
    } else if (c === 'w') {
      if (!s.pageUrl) { log('Poczekaj, aż pojawi się adres strony.'); return; }
      const kind = s.stage === 'drawn' ? 'results' : 'invites';
      const r = await santa.sendMails(kind);
      log(r.total ? 'Wysłane teraz: ' + r.ok + ' z ' + r.total + '.' + (r.failed.length ? ' Nadal się nie udało do: ' + r.failed.join(', ') + '.' : '') :
        'Wszystkie maile już wyszły. Jeśli ktoś ich nie widzi, niech sprawdzi Spam i Oferty.');
    } else if (c === 'k') {
      await stop();
    } else if (c) {
      menu();
    }
  };
}

main().catch((e) => {
  console.log('Coś poszło nie tak: ' + e.message);
  try { fs.unlinkSync(RUNNING); } catch (x) { /* */ }
  process.exit(1);
});
