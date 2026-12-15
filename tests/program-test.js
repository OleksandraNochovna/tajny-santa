/* Test całego programu „npm start” i „npm run reset” w kopii projektu, z udawanym Gmailem i udawanym tunelem.
 * Uruchom: node tests/program-test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const { createClient } = require('./client');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.stack || e)); }
}

(async () => {
  console.log('\nTest programu (npm start / npm run reset)\n');
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'santa-prog-'));
  for (const d of ['index.html', 'css', 'js', 'lib', 'fonts', 'img', 'serwer', 'node_modules', 'package.json']) {
    fs.cpSync(path.join(ROOT, d), path.join(T, d), { recursive: true });
  }
  const MAILS = path.join(T, 'wyslane-maile.json');
  const PORT = 18000 + Math.floor(Number(process.hrtime.bigint() % 1000n));

  // Udawany nodemailer: zapisuje maile do pliku.
  fs.writeFileSync(path.join(T, 'udawany-gmail.js'), `
    const Module = require('module'); const fs = require('fs');
    const orig = Module._load;
    Module._load = function (req, ...rest) {
      if (req === 'nodemailer') return { createTransport: (o) => ({
        verify: async () => { if (o.auth.pass !== 'abcdabcdabcdabcd') { const e = new Error('Invalid login'); e.code = 'EAUTH'; throw e; } return true; },
        sendMail: async (m) => { const f = ${JSON.stringify(MAILS)}; const l = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : []; l.push(m); fs.writeFileSync(f, JSON.stringify(l)); }
      }) };
      return orig.call(this, req, ...rest);
    };`);
  // Udawany cloudflared: 1. uruchomienie podaje adres i po 4 s się „zrywa”, 2. podaje nowy adres.
  fs.mkdirSync(path.join(T, 'narzedzia'));
  const fake = path.join(T, 'narzedzia', 'cloudflared');
  fs.writeFileSync(fake, `#!/usr/bin/env node
    const fs = require('fs'); const c = __dirname + '/licznik';
    const n = fs.existsSync(c) ? Number(fs.readFileSync(c)) + 1 : 1; fs.writeFileSync(c, String(n));
    console.error('INF Requesting new quick Tunnel on trycloudflare.com...');
    console.error('INF |  https://' + (n === 1 ? 'pierwszy-adres-mech-sowa' : 'drugi-adres-las-paproc') + '.trycloudflare.com  |');
    if (n === 1) setTimeout(() => process.exit(1), 4000); else setInterval(() => {}, 1000);
  `);
  fs.chmodSync(fake, 0o755);
  fs.writeFileSync(path.join(T, 'ustawienia.json'), JSON.stringify({
    gmail: 'nadawca@gmail.com', hasloAplikacji: 'abcdabcdabcdabcd', port: PORT,
    osoby: ['Sewa', 'Sasza', 'Lidia', 'Vitalij'].map((imie) => ({ imie, email: 'test+' + imie.toLowerCase() + '@example.com' }))
  }));

  let out = '';
  const prog = spawn(process.execPath, ['-r', path.join(T, 'udawany-gmail.js'), path.join(T, 'serwer', 'start.js')], { cwd: T, stdio: ['pipe', 'pipe', 'pipe'] });
  prog.stdout.on('data', (d) => { out += d; });
  prog.stderr.on('data', (d) => { out += d; });
  const waitFor = async (re, ms) => { const end = Date.now() + (ms || 15000); while (!re.test(out)) { if (Date.now() > end) throw new Error('Nie doczekałem się: ' + re + '\n--- wyjście ---\n' + out); await sleep(100); } };
  const mails = () => (fs.existsSync(MAILS) ? JSON.parse(fs.readFileSync(MAILS, 'utf8')) : []);
  const api = 'http://127.0.0.1:' + PORT + '/api';

  await step('Start: sprawdza Gmaila, przygotowuje losowanie, uruchamia tunel i pokazuje adres', async () => {
    await waitFor(/Gmail: połączenie działa/);
    await waitFor(/Przygotowano nowe losowanie/);
    await waitFor(/Strona działa pod adresem: https:\/\/pierwszy-adres-mech-sowa\.trycloudflare\.com\//);
    await waitFor(/z – wyślij zaproszenia/);
    const r = await fetch('http://127.0.0.1:' + PORT + '/');
    assert.strictEqual(r.status, 200);
  });

  await step('„z” wysyła 4 zaproszenia z adresem tunelu', async () => {
    prog.stdin.write('z\n');
    await waitFor(/Zaproszenia wysłane: 4 z 4/);
    const m = mails();
    assert.strictEqual(m.length, 4);
    m.forEach((x) => assert(x.text.includes('https://pierwszy-adres-mech-sowa.trycloudflare.com/#t=')));
    assert.deepStrictEqual(m[0].from, { name: 'Tajny Santa', address: 'nadawca@gmail.com' });
  });

  const tokens = JSON.parse(fs.readFileSync(path.join(T, 'dane', 'stan.json'), 'utf8')).tokens;

  await step('Tunel się zrywa → nowy adres → nowe linki idą same (bez Sewy, która już wysłała listę)', async () => {
    const c = createClient(async (b) => (await fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: b })).text());
    await c.SantaBackend.load(tokens[0]);
    await c.SantaBackend.submit(tokens[0], { text: 'szal', links: [], photos: [] }, 'mech sowa latarnia');
    await waitFor(/Tunel się wyłączył/, 15000);
    await waitFor(/Strona działa pod adresem: https:\/\/drugi-adres-las-paproc/, 30000);
    await waitFor(/wysłano nowe linki: 3 z 3/);
    const m = mails().slice(4);
    assert.strictEqual(m.length, 3);
    m.forEach((x) => { assert(x.text.includes('https://drugi-adres-las-paproc.trycloudflare.com/#t=')); assert(x.text.includes('To jest nowy link')); });
    assert(!m.some((x) => x.to.includes('sewa')));
  });

  await step('Pozostałe 3 listy → losowanie samo, 4 maile z wynikiem, „s” pokazuje stan bez tajemnic', async () => {
    for (const i of [1, 2, 3]) {
      const c = createClient(async (b) => (await fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: b })).text());
      await c.SantaBackend.load(tokens[i]);
      await c.SantaBackend.submit(tokens[i], { text: 'lista ' + i, links: [], photos: [] }, 'haslo numer ' + i);
    }
    await waitFor(/Maile z wynikiem: wysłane 4 z 4/);
    const res = mails().filter((x) => x.subject === 'Tajny Santa: losowanie gotowe!');
    assert.strictEqual(res.length, 4);
    prog.stdin.write('s\n');
    await waitFor(/Losowanie: TAK/);
    tokens.forEach((t) => assert(!out.includes(t), 'token w oknie programu'));
    assert(!/lista 1|lista 2|szal/.test(out), 'treść listy w oknie programu');
  });

  await step('Drugi „npm start” w tym samym czasie jest zablokowany', async () => {
    const second = spawn(process.execPath, ['-r', path.join(T, 'udawany-gmail.js'), path.join(T, 'serwer', 'start.js')], { cwd: T });
    let o = ''; second.stdout.on('data', (d) => { o += d; });
    await new Promise((r) => second.on('close', r));
    assert(o.includes('Program już działa w innym oknie'), o);
  });

  await step('„npm run reset” nie działa, dopóki program działa', async () => {
    const r = spawn(process.execPath, [path.join(T, 'serwer', 'reset.js')], { cwd: T });
    let o = ''; r.stdout.on('data', (d) => { o += d; });
    await new Promise((res) => r.on('close', res));
    assert(o.includes('jeszcze działa'), o);
    assert(fs.existsSync(path.join(T, 'dane', 'stan.json')));
  });

  await step('„k” kończy program i sprząta znacznik działania', async () => {
    prog.stdin.write('k\n');
    await new Promise((r) => prog.on('close', r));
    assert(!fs.existsSync(path.join(T, 'dane', 'serwer-dziala.pid')));
  });

  await step('„npm run reset”: bez słowa KASUJ nic nie kasuje; z KASUJ kasuje dane i (na życzenie) ustawienia', async () => {
    const run = (input) => new Promise((res) => {
      const r = spawn(process.execPath, [path.join(T, 'serwer', 'reset.js')], { cwd: T });
      let o = ''; r.stdout.on('data', (d) => { o += d; });
      r.stdin.write(input); r.stdin.end();
      r.on('close', () => res(o));
    });
    let o = await run('nie\n');
    assert(o.includes('Nic nie zostało skasowane'));
    assert(fs.existsSync(path.join(T, 'dane', 'stan.json')));
    o = await run('KASUJ\nt\n');
    assert(o.includes('Skasowane.'));
    assert(!fs.existsSync(path.join(T, 'dane')));
    assert(!fs.existsSync(path.join(T, 'ustawienia.json')));
  });

  await step('Złe hasło aplikacji Gmail: zrozumiały komunikat i koniec', async () => {
    fs.writeFileSync(path.join(T, 'ustawienia.json'), JSON.stringify({
      gmail: 'nadawca@gmail.com', hasloAplikacji: 'zlezlezlezlezlez', port: PORT,
      osoby: ['Sewa', 'Sasza', 'Lidia', 'Vitalij'].map((imie) => ({ imie, email: imie + '@example.com' }))
    }));
    const r = spawn(process.execPath, ['-r', path.join(T, 'udawany-gmail.js'), path.join(T, 'serwer', 'start.js')], { cwd: T });
    let o = ''; r.stdout.on('data', (d) => { o += d; });
    const code = await new Promise((res) => r.on('close', res));
    assert.strictEqual(code, 1);
    assert(o.includes('Gmail nie przyjął logowania') && o.includes('apppasswords'), o);
  });

  await step('Pierwsze uruchomienie bez ustawień: program pyta o Gmail, hasło aplikacji i 4 adresy', async () => {
    fs.rmSync(path.join(T, 'ustawienia.json'));
    fs.rmSync(path.join(T, 'dane'), { recursive: true, force: true });
    const r = spawn(process.execPath, ['-r', path.join(T, 'udawany-gmail.js'), path.join(T, 'serwer', 'start.js')], { cwd: T });
    let o = ''; r.stdout.on('data', (d) => { o += d; });
    const answer = async (re, text) => { const end = Date.now() + 10000; while (!re.test(o)) { if (Date.now() > end) throw new Error('Brak pytania ' + re + '\n' + o); await sleep(50); } r.stdin.write(text + '\n'); };
    await answer(/Twój adres Gmail/, 'to nie mail');
    await answer(/Twój adres Gmail.*\n?.*Twój adres Gmail/s, 'ja@gmail.com');
    await answer(/Hasło aplikacji \(16/, 'abcd abcd abcd abcd');
    for (const n of ['Sewa', 'Sasza', 'Lidia', 'Vitalij']) await answer(new RegExp('Adres e-mail: ' + n), 'ja+' + n.toLowerCase() + '@gmail.com');
    const end = Date.now() + 15000;
    while (!/Strona działa pod adresem/.test(o)) { if (Date.now() > end) throw new Error(o); await sleep(100); }
    const st = JSON.parse(fs.readFileSync(path.join(T, 'ustawienia.json'), 'utf8'));
    assert.strictEqual(st.gmail, 'ja@gmail.com');
    assert.strictEqual(st.hasloAplikacji, 'abcdabcdabcdabcd');
    assert.strictEqual(st.osoby[3].email, 'ja+vitalij@gmail.com');
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(path.join(T, 'ustawienia.json')).mode & 0o077, 0, 'ustawienia czytelne dla innych użytkowników');
    r.stdin.write('k\n');
    await new Promise((res) => r.on('close', res));
  });

  console.log('\nWynik: ' + passed + ' zaliczonych, ' + failed + ' niezaliczonych\n');
  process.exit(failed ? 1 : 0);
})();
