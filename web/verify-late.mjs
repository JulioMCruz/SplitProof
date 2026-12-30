import { readFile } from 'node:fs/promises';
import { verifyLate } from './src/late-check.ts';

import { verifyMissing } from './src/missing-check.ts';
import { verifyEarly } from './src/early-check.ts';
const early = process.argv[2] === '--early';
const missing = process.argv[2] === '--missing';
const file = process.argv[missing || early ? 3 : 2] ?? new URL(early ? './src/early-run.json' : missing ? './src/missing-run.json' : './src/late-run.json', import.meta.url);
const run = JSON.parse(await readFile(file, 'utf8'));
const total = await (early ? verifyEarly(run) : missing ? verifyMissing(run) : verifyLate(run));
const start = run.steps.find(s => s.label === (missing || early ? 'open' : 'late_price')).time;
console.table(run.steps.map(s => ({
  step: s.label, ledger: s.ledger, UTC: new Date(1000*s.time).toISOString(),
  offsetSeconds: s.time-start, submitToConfirmationMs: s.confirmed-s.started
})));
console.log(total, 'Stellar testnet receipts verified. Local sample times are advisory.');
if (run.samples) console.table(run.samples);
