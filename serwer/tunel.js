/* Tajny Santa: darmowy tunel Cloudflare (bez konta), żeby strona z komputera była widoczna w internecie.
 * Program cloudflared pobieramy z oficjalnych wydań Cloudflare na GitHubie do folderu „narzedzia”. */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const TOOLS = path.resolve(__dirname, '..', 'narzedzia');
const BASE = 'https://github.com/cloudflare/cloudflared/releases/latest/download/';

function assetName() {
  const a = process.arch === 'arm64' ? 'arm64' : 'amd64';
  if (process.platform === 'win32') return 'cloudflared-windows-amd64.exe';
  if (process.platform === 'darwin') return 'cloudflared-darwin-' + a + '.tgz';
  if (process.platform === 'linux') return 'cloudflared-linux-' + a;
  throw new Error('Nieobsługiwany system: ' + process.platform);
}

function binPath() {
  return path.join(TOOLS, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
}

async function ensureCloudflared(log) {
  const bin = binPath();
  if (fs.existsSync(bin)) return bin;
  fs.mkdirSync(TOOLS, { recursive: true });
  const name = assetName();
  log('Pobieram program tunelu (cloudflared) od Cloudflare… To jednorazowe, chwilę potrwa.');
  const res = await fetch(BASE + name, { redirect: 'follow' });
  if (!res.ok) throw new Error('Nie udało się pobrać cloudflared (HTTP ' + res.status + ').');
  const buf = Buffer.from(await res.arrayBuffer());
  if (name.endsWith('.tgz')) {
    const tgz = path.join(TOOLS, name);
    fs.writeFileSync(tgz, buf);
    execFileSync('tar', ['-xzf', tgz, '-C', TOOLS]);
    fs.unlinkSync(tgz);
  } else {
    fs.writeFileSync(bin, buf);
  }
  if (process.platform !== 'win32') fs.chmodSync(bin, 0o755);
  log('Program tunelu pobrany.');
  return bin;
}

/**
 * Uruchamia tunel i pilnuje go. onUrl(url) wywołuje się przy każdym nowym adresie
 * (na starcie i po ewentualnym ponownym uruchomieniu tunelu).
 */
function startTunnel(bin, port, { onUrl, log }) {
  let child = null, stopped = false, restarts = 0;

  function run() {
    let found = false, lastError = '';
    child = spawn(bin, ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:' + port], { stdio: ['ignore', 'pipe', 'pipe'] });
    const onData = (d) => {
      const errLine = String(d).split('\n').find((l) => /ERR|failed/i.test(l));
      if (errLine) lastError = errLine.trim().slice(0, 200);
      if (found) return;
      const m = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(String(d));
      if (m) { found = true; restarts = 0; onUrl(m[0] + '/'); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    const timer = setTimeout(() => {
      if (!found) log('Tunel jeszcze nie podał adresu… (sprawdź internet)');
    }, 30000);
    child.on('error', (e) => log('Nie udało się uruchomić tunelu: ' + e.message));
    child.on('exit', () => {
      clearTimeout(timer);
      if (stopped) return;
      restarts++;
      const wait = Math.min(60, 5 * restarts);
      if (!found && lastError) log('Tunel nie wystartował. Powód: ' + lastError);
      log('Tunel się wyłączył. Uruchamiam go ponownie za ' + wait + ' s… (adres strony może się zmienić, wtedy wyślę wszystkim nowe linki)');
      setTimeout(() => { if (!stopped) run(); }, wait * 1000);
    });
  }
  run();
  return { stop: () => { stopped = true; if (child) child.kill(); } };
}

module.exports = { ensureCloudflared, startTunnel, assetName, binPath };
