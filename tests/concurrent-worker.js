/* Osobny proces: czeka do wspólnej chwili startu i wysyła jedną listę. */
'use strict';
const fs = require('fs');
const { createGas, TEST_CONFIG, sleep } = require('./gas-mock');
const [dir, payloadFile, startAt, noLock] = process.argv.slice(2);
const gas = createGas({ dir, config: TEST_CONFIG, noLock: noLock === '1', createFileDelayMs: 300 });
const body = fs.readFileSync(payloadFile, 'utf8');
while (Date.now() < Number(startAt)) sleep(1);
const out = JSON.parse(gas.postRaw(body));
process.stdout.write(JSON.stringify(out));
