/* Tajny Santa: obsługa ekranów.
 * Cudze treści wstawiamy wyłącznie przez textContent i bezpieczne atrybuty,
 * nigdy przez innerHTML.
 * Szyfrowanie i rozmowa z serwerem są w window.SantaBackend (js/santa.js). */
(function () {
  'use strict';

  var MAX_PHOTOS = 6;
  var MAX_LINKS = 20;
  var PHOTO_MAX_PX = 1200;
  var PHOTO_QUALITY = 0.75;
  var MIN_PASSWORD = 8;

  var $ = function (id) { return document.getElementById(id); };
  var backend = window.SantaBackend;
  var token = null;
  var photos = [];      // [{ dataUrl }]
  var busy = false;

  /* ---------- Pomocnicze ---------- */

  function show(screenId) {
    var screens = document.querySelectorAll('.screen');
    for (var i = 0; i < screens.length; i++) screens[i].hidden = (screens[i].id !== screenId);
    window.scrollTo(0, 0);
  }

  function setError(el, msg) {
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function readToken() {
    var m = /(?:^#|&)t=([A-Za-z0-9_-]{43})(?:&|$)/.exec(location.hash || '');
    return m ? m[1] : null;
  }

  function draftKey() { return 'tajny-santa-szkic-' + token.slice(0, 12); }

  // Link: tylko http/https; brakujące https:// dopisujemy sami. Zwraca null, gdy link jest zły.
  function normalizeLink(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    if (!/^[a-z][a-z0-9+.\-]*:\/\//i.test(s)) {
      if (/^[a-z][a-z0-9+.\-]*:/i.test(s) && !/^[^:\/]+\.[^:\/]+:\d/.test(s) && !/^localhost:/i.test(s)) {
        return null; // np. javascript:, data:, mailto:
      }
      s = 'https://' + s;
    }
    var u;
    try { u = new URL(s); } catch (e) { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!u.hostname || u.hostname.indexOf('.') === -1) return null;
    if (s.length > 2000) return null;
    return u.href;
  }
  window.SantaNormalizeLink = normalizeLink; // dla testów

  /* ---------- Start ---------- */

  function start() {
    token = readToken();
    if (!token) { show('screen-badlink'); return; }
    show('screen-loading');
    backend.load(token).then(function (st) {
      if (st.status === 'invalid') { show('screen-badlink'); return; }
      if (st.status === 'open') { showForm(st); return; }
      if (st.status === 'submitted') { showWait(st); return; }
      if (st.status === 'drawn') { showResult(); return; }
      show('screen-badlink');
    }).catch(function () {
      show('screen-neterror');
    });
  }

  /* ---------- A. Formularz ---------- */

  var formReady = false;

  function showForm(st) {
    $('form-name').textContent = st.name || '';
    if (!formReady) { initForm(); formReady = true; }
    show('screen-form');
  }

  function addLinkRow(value) {
    var box = $('links');
    if (box.children.length >= MAX_LINKS) return null;
    var row = document.createElement('div');
    row.className = 'link-row';
    var input = document.createElement('input');
    input.type = 'url';
    input.inputMode = 'url';
    input.placeholder = 'https://…';
    input.maxLength = 2000;
    input.autocapitalize = 'off';
    input.setAttribute('autocorrect', 'off');
    input.spellcheck = false;
    input.setAttribute('aria-label', 'Link');
    input.value = value || '';
    input.addEventListener('input', saveDraft);
    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'icon-btn';
    del.setAttribute('aria-label', 'Usuń link');
    del.textContent = '×';
    del.addEventListener('click', function () {
      if (busy) return;
      row.remove();
      if (!box.children.length) addLinkRow('');
      updateLinkButton();
      saveDraft();
    });
    row.appendChild(input);
    row.appendChild(del);
    box.appendChild(row);
    updateLinkButton();
    return input;
  }

  function updateLinkButton() {
    $('add-link').hidden = $('links').children.length >= MAX_LINKS;
  }

  function linkValues() {
    var inputs = $('links').querySelectorAll('input');
    var out = [];
    for (var i = 0; i < inputs.length; i++) out.push(inputs[i].value);
    return out;
  }

  var draftTimer = null;
  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(function () {
      try {
        localStorage.setItem(draftKey(), JSON.stringify({ text: $('wish-text').value, links: linkValues() }));
      } catch (e) { /* brak miejsca lub tryb prywatny: trudno */ }
    }, 300);
  }

  function loadDraft() {
    try {
      var d = JSON.parse(localStorage.getItem(draftKey()) || 'null');
      if (d && typeof d === 'object') return d;
    } catch (e) { /* ignorujemy */ }
    return null;
  }

  function clearDraft() {
    clearTimeout(draftTimer);
    try { localStorage.removeItem(draftKey()); } catch (e) { /* ignorujemy */ }
  }

  function initForm() {
    var d = loadDraft();
    if (d && typeof d.text === 'string') $('wish-text').value = d.text;
    var links = (d && Array.isArray(d.links)) ? d.links.filter(function (x) { return typeof x === 'string'; }) : [];
    if (!links.length) links = [''];
    links.slice(0, MAX_LINKS).forEach(function (l) { addLinkRow(l); });

    $('wish-text').addEventListener('input', saveDraft);
    $('add-link').addEventListener('click', function () {
      var inp = addLinkRow('');
      if (inp) inp.focus();
    });
    $('photo-input').addEventListener('change', onPhotos);
    $('wish-form').addEventListener('submit', onSubmit);
    $('confirm-no').addEventListener('click', closeConfirm);
    $('confirm-yes').addEventListener('click', doSend);
    renderThumbs();
  }

  /* Zdjęcia: zmniejszamy do 1200 px i zapisujemy jako JPEG 0,75 (to usuwa też lokalizację). */
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  function shrink(file) {
    return loadImage(file).then(function (r) {
      var w = r.img.naturalWidth, h = r.img.naturalHeight;
      if (!w || !h) { URL.revokeObjectURL(r.url); throw new Error('decode'); }
      var scale = Math.min(1, PHOTO_MAX_PX / Math.max(w, h));
      var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
      var c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(r.img, 0, 0, cw, ch);
      URL.revokeObjectURL(r.url);
      var dataUrl = c.toDataURL('image/jpeg', PHOTO_QUALITY);
      if (dataUrl.indexOf('data:image/jpeg;base64,') !== 0) throw new Error('encode');
      return dataUrl;
    });
  }

  function onPhotos(ev) {
    var files = Array.prototype.slice.call(ev.target.files || []);
    ev.target.value = '';
    setError($('photo-error'), '');
    if (!files.length || busy) return;
    var free = MAX_PHOTOS - photos.length;
    var tooMany = files.length > free;
    files = files.slice(0, Math.max(0, free));
    var failed = [];
    var chain = Promise.resolve();
    files.forEach(function (f) {
      chain = chain.then(function () {
        return shrink(f).then(function (dataUrl) {
          photos.push({ dataUrl: dataUrl });
          renderThumbs();
        }).catch(function () { failed.push(f.name || 'zdjęcie'); });
      });
    });
    chain.then(function () {
      var msgs = [];
      if (failed.length) {
        msgs.push('Nie udało się odczytać: ' + failed.join(', ') +
          '. Ten telefon nie obsługuje tego formatu (np. HEIC). Zrób zrzut ekranu zdjęcia albo wybierz inne.');
      }
      if (tooMany) msgs.push('Można dodać najwyżej ' + MAX_PHOTOS + ' zdjęć.');
      setError($('photo-error'), msgs.join(' '));
    });
  }

  function renderThumbs() {
    var box = $('thumbs');
    box.textContent = '';
    photos.forEach(function (p, i) {
      var t = document.createElement('div');
      t.className = 'thumb';
      var img = document.createElement('img');
      img.src = p.dataUrl;
      img.alt = 'Zdjęcie ' + (i + 1);
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'remove';
      del.setAttribute('aria-label', 'Usuń zdjęcie ' + (i + 1));
      var x = document.createElement('span');
      x.textContent = '×';
      del.appendChild(x);
      del.addEventListener('click', function () {
        if (busy) return;
        photos.splice(i, 1);
        renderThumbs();
        setError($('photo-error'), '');
      });
      t.appendChild(img);
      t.appendChild(del);
      box.appendChild(t);
    });
    $('photo-count').textContent = '(' + photos.length + ' z ' + MAX_PHOTOS + ')';
    $('photo-btn').classList.toggle('disabled', photos.length >= MAX_PHOTOS);
    $('photo-input').disabled = photos.length >= MAX_PHOTOS;
  }

  // Zbiera i sprawdza dane. Zwraca { data } albo { error }.
  function collect() {
    var text = $('wish-text').value.replace(/\r\n?/g, '\n').trim();
    var links = [];
    var raw = linkValues();
    for (var i = 0; i < raw.length; i++) {
      if (!raw[i].trim()) continue;
      var n = normalizeLink(raw[i]);
      if (n === null) {
        return { error: 'Ten link wygląda na błędny: „' + raw[i].trim().slice(0, 60) + '”. Dozwolone są tylko zwykłe adresy stron (http lub https).' };
      }
      links.push(n);
    }
    if (!text && !links.length && !photos.length) {
      return { error: 'Wpisz choć jedno życzenie, dodaj link albo zdjęcie.' };
    }
    var p1 = $('pass1').value, p2 = $('pass2').value;
    if (p1.length < MIN_PASSWORD) return { error: 'Hasło musi mieć co najmniej 8 znaków.' };
    if (p1 !== p2) return { error: 'Hasła nie są takie same. Wpisz je jeszcze raz.' };
    return {
      data: { text: text, links: links, photos: photos.map(function (p) { return p.dataUrl; }) },
      password: p1
    };
  }

  var pending = null;

  function onSubmit(ev) {
    ev.preventDefault();
    if (busy) return;
    var r = collect();
    if (r.error) { setError($('form-error'), r.error); return; }
    setError($('form-error'), '');
    pending = r;
    $('confirm').hidden = false;
    $('confirm-no').focus();
  }

  function closeConfirm() {
    $('confirm').hidden = true;
    pending = null;
    $('send-btn').focus();
  }

  function setBusy(on) {
    busy = on;
    $('send-btn').disabled = on;
    $('send-btn').textContent = on ? 'Wysyłam…' : 'Wyślij';
    var els = $('wish-form').querySelectorAll('input, textarea, .icon-btn, #add-link');
    for (var i = 0; i < els.length; i++) els[i].disabled = on;
    if (!on) renderThumbs();
  }

  function progress(fraction, text) {
    $('progress').hidden = false;
    $('progress-fill').style.width = Math.round(Math.max(0, Math.min(1, fraction)) * 100) + '%';
    $('progress-text').textContent = text || '';
  }

  function doSend() {
    var r = pending;
    $('confirm').hidden = true;
    pending = null;
    if (!r || busy) return;
    setBusy(true);
    setError($('form-error'), '');
    progress(0.02, 'Przygotowuję…');
    backend.submit(token, r.data, r.password, progress).then(function (res) {
      clearDraft();
      $('pass1').value = ''; $('pass2').value = '';
      setBusy(false);
      $('progress').hidden = true;
      if (res.drawn) showResult();
      else showWait(res);
    }).catch(function (err) {
      setBusy(false);
      $('progress').hidden = true;
      var code = err && err.code;
      if (code === 'already') {
        clearDraft();
        start();
        return;
      }
      if (code === 'invalid') { show('screen-badlink'); return; }
      if (code === 'toolarge') {
        setError($('form-error'), 'Lista jest za duża. Usuń jedno lub dwa zdjęcia i spróbuj ponownie.');
        return;
      }
      setError($('form-error'), 'Nie udało się wysłać. Sprawdź internet i kliknij „Wyślij” jeszcze raz. Nic się nie zgubiło.');
    });
  }

  /* ---------- B. Czekanie ---------- */

  function showWait(st) {
    $('ready-count').textContent = String(st.ready || 0);
    $('ready-total').textContent = String(st.total || 4);
    show('screen-wait');
  }

  /* ---------- C. Wynik ---------- */

  var resultReady = false;

  function showResult() {
    if (!resultReady) {
      $('unlock-form').addEventListener('submit', onUnlock);
      resultReady = true;
    }
    show('screen-result');
  }

  function onUnlock(ev) {
    ev.preventDefault();
    if (busy) return;
    var pass = $('unlock-pass').value;
    if (!pass) { setError($('unlock-error'), 'Wpisz hasło.'); return; }
    busy = true;
    $('unlock-btn').disabled = true;
    $('unlock-progress').hidden = false;
    setError($('unlock-error'), '');
    backend.reveal(token, pass).then(function (res) {
      $('unlock-pass').value = '';
      renderReveal(res);
    }).catch(function (err) {
      var code = err && err.code;
      if (code === 'badpass') setError($('unlock-error'), 'To nie to hasło, spróbuj jeszcze raz.');
      else if (code === 'invalid') show('screen-badlink');
      else setError($('unlock-error'), 'Nie udało się połączyć. Sprawdź internet i spróbuj ponownie.');
    }).then(function () {
      busy = false;
      $('unlock-btn').disabled = false;
      $('unlock-progress').hidden = true;
    });
  }

  function renderReveal(res) {
    var list = res.list || {};
    $('target-name').textContent = String(res.name || '');

    var text = typeof list.text === 'string' ? list.text : '';
    $('target-text').textContent = text;
    $('target-text-card').hidden = !text;

    var ul = $('target-links');
    ul.textContent = '';
    (Array.isArray(list.links) ? list.links : []).forEach(function (l) {
      var href = normalizeLink(l);
      if (!href) return;
      var li = document.createElement('li');
      var a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = href;
      li.appendChild(a);
      ul.appendChild(li);
    });
    $('target-links-card').hidden = !ul.children.length;

    var box = $('target-photos');
    box.textContent = '';
    (Array.isArray(list.photos) ? list.photos : []).forEach(function (src, i) {
      if (typeof src !== 'string' || src.indexOf('data:image/jpeg;base64,') !== 0) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'thumb';
      b.setAttribute('aria-label', 'Powiększ zdjęcie ' + (i + 1));
      var img = document.createElement('img');
      img.src = src;
      img.alt = 'Zdjęcie ' + (i + 1);
      b.appendChild(img);
      b.addEventListener('click', function () { openLightbox(src); });
      box.appendChild(b);
    });
    $('target-photos-card').hidden = !box.children.length;

    $('unlock-box').hidden = true;
    $('reveal').hidden = false;
    window.scrollTo(0, 0);
  }

  function openLightbox(src) {
    $('lightbox-img').src = src;
    $('lightbox').hidden = false;
  }
  function closeLightbox() {
    $('lightbox').hidden = true;
    $('lightbox-img').removeAttribute('src');
  }

  /* ---------- Wspólne ---------- */

  $('lightbox').addEventListener('click', closeLightbox);
  $('retry-load').addEventListener('click', start);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!$('lightbox').hidden) closeLightbox();
    else if (!$('confirm').hidden) closeConfirm();
  });
  // Po powrocie do karty odświeżamy licznik gotowych list.
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && !$('screen-wait').hidden) start();
  });
  window.addEventListener('hashchange', function () { location.reload(); });

  start();
})();
