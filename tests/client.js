/* Uruchamia js/santa.js (kod przeglądarki) w Node, w osobnym „oknie” z WebCrypto. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { webcrypto } = require('crypto');
const ROOT = path.resolve(__dirname, '..');

function createClient(transport) {
  const sandbox = {
    crypto: webcrypto, TextEncoder, TextDecoder, atob, btoa,
    setInterval, clearInterval, setTimeout, clearTimeout, console
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.__encode = (s) => Array.from(new TextEncoder().encode(s));
  delete sandbox.TextEncoder;
  const ctx = vm.createContext(sandbox);
  // TextEncoder zwracający tablicę z tego samego „okna” co biblioteka (jak w przeglądarce).
  vm.runInContext('var TextEncoder = function () {}; TextEncoder.prototype.encode = function (s) { return new Uint8Array(__encode(s)); };', ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'lib', 'nacl-fast.min.js'), 'utf8'), ctx, { filename: 'nacl-fast.min.js' });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'santa.js'), 'utf8'), ctx, { filename: 'santa.js' });
  ctx.SantaInternals.setTransport(transport);
  return ctx;
}
module.exports = { createClient };
