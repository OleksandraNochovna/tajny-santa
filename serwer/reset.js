/* Tajny Santa: kasuje wszystko (klucze, tokeny, listy, wynik). Uruchom: npm run reset */
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'dane');
const SETTINGS = path.join(ROOT, 'ustawienia.json');
const RUNNING = path.join(DATA, 'serwer-dziala.pid');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
// Odpowiedzi czekają w kolejce, więc nic nie ginie, nawet gdy ktoś wklei kilka linijek naraz.
const lines = [], waiters = [];
rl.on('line', (l) => { if (waiters.length) waiters.shift()(l); else lines.push(l); });
rl.on('close', () => { while (waiters.length) waiters.shift()(''); });
const ask = (q) => { process.stdout.write(q); return new Promise((r) => (lines.length ? r(lines.shift()) : waiters.push(r))).then((a) => String(a).trim()); };

(async () => {
  try {
    const pid = Number(fs.readFileSync(RUNNING, 'utf8'));
    process.kill(pid, 0);
    console.log('Program Tajny Santa jeszcze działa. Najpierw zakończ go (w jego oknie wpisz k).');
    process.exit(1);
  } catch (e) { /* nie działa, można kasować */ }

  console.log('\nUWAGA: to skasuje wszystkie listy, hasła i wynik losowania, bez możliwości odzyskania.');
  console.log('Stare linki przestaną działać. Wszyscy będą musieli wysłać listy jeszcze raz.\n');
  const a = await ask('Żeby potwierdzić, wpisz słowo KASUJ: ');
  if (a !== 'KASUJ') { console.log('Nic nie zostało skasowane.'); rl.close(); return; }
  fs.rmSync(DATA, { recursive: true, force: true });
  console.log('Skasowane.');
  if (fs.existsSync(SETTINGS)) {
    const b = await ask('Czy usunąć też ustawienia (adresy e-mail i hasło aplikacji Gmail)? Wpisz t albo n: ');
    if (b.toLowerCase() === 't') { fs.rmSync(SETTINGS, { force: true }); console.log('Ustawienia usunięte. Przy następnym  npm start  program zapyta o nie od nowa.'); }
  }
  console.log('\nŻeby zacząć nowe losowanie, wpisz:  npm start\n');
  rl.close();
})();
