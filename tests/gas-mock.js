/* Makiety usług Google Apps Script do testów w Node.
 * Dane (Properties, Dysk, maile, blokada) trzymane są w folderze na dysku,
 * żeby kilka procesów naraz mogło pracować na tych samych danych (test jednoczesnych wysłań). */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');

function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

function readJson(file, def) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return def; }
}
function writeJson(file, obj) {
  const tmp = file + '.' + process.pid + '.' + Math.random().toString(36).slice(2) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
}

/**
 * opts: {
 *   dir: folder z danymi (wspólny dla procesów),
 *   noLock: true → blokada nic nie robi (do pokazania, że bez niej test wykrywa błąd),
 *   createFileDelayMs: sztuczne opóźnienie zapisu pliku (poszerza „okno wyścigu”),
 *   failEmails: [adresy], na które wysyłka ma się nie udać
 * }
 */
function createGas(opts) {
  const dir = opts.dir;
  fs.mkdirSync(path.join(dir, 'drive'), { recursive: true });
  const mailsFile = path.join(dir, 'mails.json');
  const logsFile = path.join(dir, 'logs.json');
  const foldersFile = path.join(dir, 'folders.json');
  const lockDir = path.join(dir, 'lock');
  const failEmails = opts.failEmails || [];

  const appendLog = (msg) => { const l = readJson(logsFile, []); l.push(String(msg)); writeJson(logsFile, l); };

  // Każdy klucz w osobnym pliku: zapis jednego klucza nie nadpisuje innych (tak jak w Apps Script).
  const MAX_VALUE = 9 * 1024, MAX_TOTAL = 500 * 1024;
  const propsDir = path.join(dir, 'props');
  fs.mkdirSync(propsDir, { recursive: true });
  const keyFile = (k) => path.join(propsDir, Buffer.from(k).toString('hex'));
  const readAll = () => {
    const out = {};
    for (const f of fs.readdirSync(propsDir)) {
      if (f.endsWith('.tmp')) continue;
      try { out[Buffer.from(f, 'hex').toString()] = fs.readFileSync(path.join(propsDir, f), 'utf8'); } catch (e) { /* właśnie usunięty */ }
    }
    return out;
  };
  const props = {
    getProperty: (k) => { try { return fs.readFileSync(keyFile(k), 'utf8'); } catch (e) { return null; } },
    setProperty: (k, v) => props.setProperties({ [k]: v }),
    setProperties: (obj) => {
      for (const k of Object.keys(obj)) {
        if (Buffer.byteLength(k + String(obj[k]), 'utf8') > MAX_VALUE) throw new Error('Property za duża: ' + k);
      }
      for (const k of Object.keys(obj)) {
        const tmp = keyFile(k) + '.' + process.pid + '.tmp';
        fs.writeFileSync(tmp, String(obj[k]));
        fs.renameSync(tmp, keyFile(k));
      }
      if (Buffer.byteLength(JSON.stringify(readAll()), 'utf8') > MAX_TOTAL) throw new Error('Za dużo danych w Properties');
      return props;
    },
    deleteProperty: (k) => { try { fs.unlinkSync(keyFile(k)); } catch (e) { /* */ } return props; },
    deleteAllProperties: () => { for (const f of fs.readdirSync(propsDir)) fs.unlinkSync(path.join(propsDir, f)); return props; },
    getProperties: () => readAll()
  };

  function makeLock() {
    let held = false;
    const acquire = (ms) => {
      if (opts.noLock) { held = true; return true; }
      const end = Date.now() + ms;
      for (;;) {
        try { fs.mkdirSync(lockDir); held = true; return true; } catch (e) { if (e.code !== 'EEXIST') throw e; }
        if (Date.now() > end) return false;
        sleep(5);
      }
    };
    return {
      tryLock: (ms) => acquire(ms),
      waitLock: (ms) => { if (!acquire(ms)) throw new Error('Lock timeout'); },
      releaseLock: () => { if (held && !opts.noLock) { try { fs.rmdirSync(lockDir); } catch (e) { /* */ } } held = false; },
      hasLock: () => held
    };
  }

  function fileObj(id) {
    const meta = readJson(path.join(dir, 'drive', id + '.json'), null);
    if (!meta) throw new Error('Nie ma pliku');
    return {
      getId: () => id,
      getName: () => meta.name,
      getParents: () => { const arr = [folderObj(meta.folder)]; let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; },
      getBlob: () => ({ getDataAsString: () => fs.readFileSync(path.join(dir, 'drive', id + '.dat'), 'utf8') }),
      setTrashed: (t) => { meta.trashed = !!t; writeJson(path.join(dir, 'drive', id + '.json'), meta); }
    };
  }
  function folderObj(id) {
    const folders = readJson(foldersFile, {});
    if (!folders[id]) throw new Error('Nie ma folderu');
    return {
      getId: () => id,
      createFile: (blob) => {
        if (opts.createFileDelayMs) sleep(opts.createFileDelayMs);
        const fid = 'F' + nodeCrypto.randomBytes(16).toString('hex');
        fs.writeFileSync(path.join(dir, 'drive', fid + '.dat'), blob.getDataAsString());
        writeJson(path.join(dir, 'drive', fid + '.json'), { name: blob.getName(), folder: id, trashed: false });
        return fileObj(fid);
      },
      setTrashed: (t) => { const f = readJson(foldersFile, {}); f[id].trashed = !!t; writeJson(foldersFile, f); }
    };
  }

  const sandbox = {
    PropertiesService: { getScriptProperties: () => props },
    LockService: { getScriptLock: () => makeLock() },
    Utilities: {
      getUuid: () => nodeCrypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, str, cs) => Array.from(nodeCrypto.createHash('sha256').update(String(str), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (data, mime, name) => ({ getDataAsString: () => String(data), getName: () => name, getContentType: () => mime })
    },
    DriveApp: {
      createFolder: (name) => {
        const id = 'D' + nodeCrypto.randomBytes(12).toString('hex');
        const f = readJson(foldersFile, {}); f[id] = { name, trashed: false }; writeJson(foldersFile, f);
        return folderObj(id);
      },
      getFolderById: (id) => folderObj(id),
      getFileById: (id) => fileObj(id)
    },
    MailApp: {
      sendEmail: (m) => {
        if (failEmails.includes(m.to)) throw new Error('Mail nie wyszedł');
        const l = readJson(mailsFile, []); l.push(m); writeJson(mailsFile, l);
      },
      getRemainingDailyQuota: () => 100
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (s) => { const o = { content: String(s), setMimeType: () => o, getContent: () => o.content }; return o; }
    },
    Logger: { log: (m) => appendLog(m) },
    console: { log: (m) => appendLog(m), error: (m) => appendLog(m), warn: (m) => appendLog(m), info: (m) => appendLog(m) }
  };
  // Apps Script nie ma Math.random do kluczy, ale ma go w ogóle. Zamieniamy na pułapkę, żeby wykryć jego użycie.
  const ctx = vm.createContext(sandbox);
  vm.runInContext("Math.random = function () { throw new Error('Math.random() użyte w Code.gs!'); };", ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script', 'nacl.gs'), 'utf8'), ctx, { filename: 'nacl.gs' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script', 'Code.gs'), 'utf8'), ctx, { filename: 'Code.gs' });
  if (typeof opts.config === 'function') opts.config(ctx.CONFIG);

  return {
    ctx,
    props: () => props.getProperties(),
    mails: () => readJson(mailsFile, []),
    logs: () => readJson(logsFile, []),
    driveFiles: () => fs.readdirSync(path.join(dir, 'drive')).filter((f) => f.endsWith('.dat'))
      .map((f) => ({ id: f.slice(0, -4), data: fs.readFileSync(path.join(dir, 'drive', f), 'utf8') })),
    post: (obj) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(obj) } }).getContent()),
    postRaw: (s) => ctx.doPost({ postData: { contents: s } }).getContent()
  };
}

const TEST_CONFIG = (c) => {
  c.PAGE_URL = 'https://przyklad.github.io/tajny-santa/';
  c.PEOPLE = [
    { name: 'Sewa', email: 'test+sewa@example.com' },
    { name: 'Sasza', email: 'test+sasza@example.com' },
    { name: 'Lidia', email: 'test+lidia@example.com' },
    { name: 'Vitalij', email: 'test+vitalij@example.com' }
  ];
};

module.exports = { createGas, TEST_CONFIG, sleep, ROOT };
