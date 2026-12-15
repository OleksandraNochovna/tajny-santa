/* Udawany serwer, TYLKO do podglądu wyglądu. Nic nie wysyła, dane są przykładowe.
 * Ekran wybiera się parametrem ?ekran=form|wait|result|badlink|neterror */
(function () {
  'use strict';
  var fromName = /^podglad:(\w+)$/.exec(window.name || '');
  var ekran = (/[?&]ekran=(\w+)/.exec(location.search) || [])[1] || (fromName && fromName[1]) || 'form';
  if (!/#t=/.test(location.hash)) {
    try { history.replaceState(null, '', location.pathname + location.search + '#t=' + 'A'.repeat(43)); } catch (e) { /* ignorujemy */ }
  }

  // Pasek przełączania ekranów (tylko w podglądzie).
  document.addEventListener('DOMContentLoaded', function () {
    var bar = document.createElement('nav');
    var st = bar.style;
    st.position = 'sticky'; st.top = '0'; st.zIndex = '5'; st.display = 'flex'; st.flexWrap = 'wrap';
    st.gap = '6px'; st.justifyContent = 'center'; st.padding = '8px'; st.margin = '-16px -12px 14px';
    st.background = 'rgba(29,34,28,.95)'; st.borderBottom = '1px solid #67736C';
    var lab = document.createElement('span');
    lab.textContent = 'Podgląd (dane przykładowe):';
    lab.style.width = '100%'; lab.style.textAlign = 'center'; lab.style.fontSize = '13px'; lab.style.color = '#A3A58B';
    bar.appendChild(lab);
    [['form', 'A. Lista'], ['wait', 'B. Czekanie'], ['result', 'C. Wynik'], ['badlink', 'D. Zły link']].forEach(function (x) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = x[1];
      var bs = b.style;
      bs.minHeight = '40px'; bs.padding = '6px 12px'; bs.borderRadius = '999px'; bs.font = '600 14px Manrope, sans-serif';
      bs.color = '#E2E2D8'; bs.cursor = 'pointer';
      bs.border = '1px solid ' + (x[0] === ekran ? '#C2B49C' : '#67736C');
      bs.background = x[0] === ekran ? '#5F6239' : 'transparent';
      b.addEventListener('click', function () { window.name = 'podglad:' + x[0]; location.reload(); });
      bar.appendChild(b);
    });
    document.body.insertBefore(bar, document.body.firstChild);
    if (ekran === 'result') {
      var hint = document.createElement('p');
      hint.className = 'muted small center';
      hint.textContent = 'W podglądzie hasło to: mech sowa latarnia';
      var f = document.getElementById('unlock-form');
      f.parentNode.insertBefore(hint, f.nextSibling);
    }
  });
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  function samplePhoto(c1, c2, label) {
    var c = document.createElement('canvas');
    c.width = 900; c.height = 900;
    var g = c.getContext('2d');
    var gr = g.createLinearGradient(0, 0, 900, 900);
    gr.addColorStop(0, c1); gr.addColorStop(1, c2);
    g.fillStyle = gr; g.fillRect(0, 0, 900, 900);
    g.fillStyle = 'rgba(226,226,216,.85)';
    g.font = 'italic 90px Georgia';
    g.textAlign = 'center';
    g.fillText(label, 450, 480);
    return c.toDataURL('image/jpeg', 0.75);
  }

  window.SantaBackend = {
    load: function () {
      return wait(300).then(function () {
        if (ekran === 'neterror') throw new Error('net');
        var st = { form: 'open', wait: 'submitted', result: 'drawn' }[ekran] || 'invalid';
        return { status: st, name: 'Sasza', ready: 2, total: 4 };
      });
    },
    submit: function (token, data, password, onProgress) {
      onProgress(0.2, 'Szyfruję zdjęcia…');
      return wait(700).then(function () { onProgress(0.6, 'Wysyłam…'); return wait(900); })
        .then(function () { return { ready: 3, total: 4, drawn: false }; });
    },
    reveal: function (token, password) {
      return wait(800).then(function () {
        if (password !== 'mech sowa latarnia') { var e = new Error('badpass'); e.code = 'badpass'; throw e; }
        return {
          name: 'Lidia',
          list: {
            text: 'Marzę o ciepłym, wełnianym szalu w kolorze butelkowej zieleni 🧣\n\n' +
                  'Chętnie dostanę też książkę o polskich grzybach albo zielnik — coś, co można czytać zimą przy herbacie.\n\n' +
                  'Świece o zapachu lasu, żółwie łodzie, ćmy i źdźbła — wszystko, co pachnie jesienią. ✨',
            links: ['https://example.com/szal-welniany', 'https://example.com/ksiazka/grzyby-polski', 'https://example.com/swieca-las'],
            photos: [samplePhoto('#5F6239', '#1D221C', 'szal'), samplePhoto('#67736C', '#2B3328', 'książka'), samplePhoto('#C2B49C', '#5F6239', 'świeca')]
          }
        };
      });
    }
  };
})();
