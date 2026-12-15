/* Tajny Santa: szyfrowanie w przeglądarce i rozmowa z serwerem (Google Apps Script).
 *
 * Hasło nigdy nie opuszcza telefonu. Na serwer trafiają tylko:
 * token, klucz publiczny, sól, zaszyfrowany klucz prywatny, zaszyfrowana lista
 * i klucz K zaszyfrowany kluczem publicznym serwera.
 *
 * Używa: tweetnacl (lib/nacl-fast.min.js) i WebCrypto (PBKDF2-SHA256).
 */
(function (root) {
  'use strict';

  var nacl = root.nacl;
  var PBKDF2_ITERATIONS = 600000;
  var BUNDLE_SIZE = 512;                 // stała długość paczki z wynikiem (musi być taka sama jak w Code.gs)
  var MAX_LIST_B64 = 9 * 1024 * 1024;    // limit rozmiaru zaszyfrowanej listy (musi być taki sam jak w Code.gs)

  /* ---------- Pomocnicze ---------- */

  function err(code) { var e = new Error(code); e.code = code; return e; }

  function utf8(s) { return new TextEncoder().encode(s); }
  function fromUtf8(b) { return new TextDecoder('utf-8', { fatal: true }).decode(b); }

  function toB64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }
  function fromB64(str) {
    if (typeof str !== 'string') throw err('format');
    var s = atob(str);
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function concat() {
    var len = 0, i;
    for (i = 0; i < arguments.length; i++) len += arguments[i].length;
    var out = new Uint8Array(len), off = 0;
    for (i = 0; i < arguments.length; i++) { out.set(arguments[i], off); off += arguments[i].length; }
    return out;
  }

  // Klucz z hasła: PBKDF2-SHA256, 600 000 iteracji, 32 bajty.
  function passwordKey(password, salt, iterations) {
    var pw = utf8(String(password).normalize('NFC'));
    return root.crypto.subtle.importKey('raw', pw, 'PBKDF2', false, ['deriveBits']).then(function (k) {
      return root.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' }, k, 256);
    }).then(function (bits) { return new Uint8Array(bits); });
  }

  // Szyfrowanie symetryczne: nonce (24 B) + secretbox.
  function seal(msg, key) {
    var nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
    return concat(nonce, nacl.secretbox(msg, nonce, key));
  }
  function open(box, key) {
    if (box.length < 24 + 16) return null;
    return nacl.secretbox.open(box.subarray(24), box.subarray(0, 24), key);
  }

  // Szyfrowanie dla klucza publicznego: jednorazowa para kluczy (32 B) + nonce (24 B) + box.
  function sealTo(msg, publicKey) {
    var eph = nacl.box.keyPair();
    var nonce = nacl.randomBytes(nacl.box.nonceLength);
    var out = concat(eph.publicKey, nonce, nacl.box(msg, nonce, publicKey, eph.secretKey));
    eph.secretKey.fill(0);
    return out;
  }
  function openFrom(box, secretKey) {
    if (box.length < 32 + 24 + 16) return null;
    return nacl.box.open(box.subarray(56), box.subarray(32, 56), box.subarray(0, 32), secretKey);
  }

  /* ---------- Połączenie z serwerem ---------- */

  // POST z Content-Type text/plain, żeby przeglądarka nie robiła zapytania wstępnego (CORS preflight).
  var transport = function (body) {
    var url = root.SANTA_CONFIG && root.SANTA_CONFIG.API_URL;
    if (!url) return Promise.reject(err('network'));
    return root.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: body,
      redirect: 'follow',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer'
    }).then(function (r) {
      if (!r.ok) throw err('network');
      return r.text();
    });
  };

  function call(payload) {
    return transport(JSON.stringify(payload)).catch(function (e) {
      throw err('network');
    }).then(function (text) {
      var res;
      try { res = JSON.parse(text); } catch (e) { throw err('network'); }
      if (!res || res.ok !== true) throw err((res && res.error) || 'server');
      return res;
    });
  }

  /* ---------- API dla app.js ---------- */

  var cache = { token: null, serverPub: null };

  function load(token) {
    return call({ action: 'state', token: token }).then(function (res) {
      cache.token = token;
      cache.serverPub = res.serverPub || null;
      return { status: res.status, name: res.name, ready: res.ready, total: res.total };
    }).catch(function (e) {
      if (e.code === 'invalid') return { status: 'invalid' };
      throw e;
    });
  }

  // Przygotowana (zaszyfrowana) wysyłka. Przy ponownej próbie po błędzie sieci
  // wysyłamy dokładnie to samo, z tym samym identyfikatorem, więc nie ma podwójnego zapisu.
  var prepared = null;

  function prepare(token, data, password, onProgress) {
    var fingerprint = token + '\u0000' + password + '\u0000' + JSON.stringify(data);
    if (prepared && prepared.fingerprint === fingerprint) return Promise.resolve(prepared.payload);
    if (!cache.serverPub || cache.token !== token) return Promise.reject(err('network'));
    var serverPub = fromB64(cache.serverPub);
    if (serverPub.length !== 32) return Promise.reject(err('server'));

    onProgress(0.08, 'Szyfruję listę…');
    var list = {
      v: 1,
      text: String(data.text || ''),
      links: (data.links || []).map(String),
      photos: (data.photos || []).map(String)
    };
    var K = nacl.randomBytes(32);
    var encList = toB64(seal(utf8(JSON.stringify(list)), K));
    if (encList.length > MAX_LIST_B64) { K.fill(0); return Promise.reject(err('toolarge')); }
    var encK = toB64(sealTo(K, serverPub));
    K.fill(0);

    var kp = nacl.box.keyPair();
    var salt = nacl.randomBytes(16);
    onProgress(0.25, 'Zabezpieczam hasłem…');
    return passwordKey(password, salt, PBKDF2_ITERATIONS).then(function (pk) {
      var encSk = toB64(seal(kp.secretKey, pk));
      pk.fill(0);
      kp.secretKey.fill(0);
      var payload = {
        action: 'submit',
        token: token,
        pub: toB64(kp.publicKey),
        salt: toB64(salt),
        iter: PBKDF2_ITERATIONS,
        encSk: encSk,
        encK: encK,
        encList: encList,
        sid: toB64(nacl.randomBytes(18))
      };
      prepared = { fingerprint: fingerprint, payload: payload };
      return payload;
    });
  }

  function submit(token, data, password, onProgress) {
    onProgress = onProgress || function () {};
    return prepare(token, data, password, onProgress).then(function (payload) {
      onProgress(0.45, 'Wysyłam… To może potrwać chwilę.');
      var cur = 0.45;
      var timer = setInterval(function () {
        // Fetch nie podaje postępu wysyłania, więc pasek powoli dochodzi do 90%.
        cur = Math.min(0.9, cur + (0.9 - cur) * 0.08);
        onProgress(cur, 'Wysyłam… To może potrwać chwilę.');
      }, 400);
      return call(payload).then(function (res) {
        clearInterval(timer);
        prepared = null;
        onProgress(1, 'Gotowe!');
        return { ready: res.ready, total: res.total, drawn: !!res.drawn };
      }, function (e) {
        clearInterval(timer);
        throw e;
      });
    });
  }

  function reveal(token, password) {
    var sk = null;
    return call({ action: 'state', token: token }).then(function (st) {
      if (st.status !== 'drawn') throw err('notyet');
      var salt = fromB64(st.salt);
      return passwordKey(password, salt, st.iter || PBKDF2_ITERATIONS).then(function (pk) {
        sk = open(fromB64(st.encSk), pk);
        pk.fill(0);
        if (!sk || sk.length !== 32) throw err('badpass');
        var plain = openFrom(fromB64(st.bundle), sk);
        sk.fill(0);
        if (!plain) throw err('badpass');
        var b = JSON.parse(fromUtf8(plain));
        return call({ action: 'file', token: token, fileId: String(b.f) }).then(function (res) {
          var K = fromB64(b.k);
          var listBytes = open(fromB64(res.data), K);
          K.fill(0);
          if (!listBytes) throw err('server');
          var list = JSON.parse(fromUtf8(listBytes));
          return { name: String(b.n), list: list };
        });
      });
    });
  }

  root.SantaBackend = { load: load, submit: submit, reveal: reveal };

  // Do testów automatycznych.
  root.SantaInternals = {
    setTransport: function (fn) { transport = fn; },
    toB64: toB64, fromB64: fromB64, BUNDLE_SIZE: BUNDLE_SIZE, MAX_LIST_B64: MAX_LIST_B64
  };
})(typeof window !== 'undefined' ? window : globalThis);
