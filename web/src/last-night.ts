// Last night's dividend of BENJI, read from Stellar's main network: `npm run night`.

import { lastNight } from "./night.ts";

const night = await lastNight();
const count = (value: number, digits = 2) =>
  value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const million = 1_000_000 * night.rate;

console.log(`BENJI paid its dividend of ${night.date} in new shares.`);
console.log(`  Rate      ${(night.rate * 100).toFixed(9)}%`);
console.log(`  Paid      ${count(night.amount)} BENJI in ${count(night.payments, 0)} payments`);
console.log(`  Done at   ${new Date(night.paid).toISOString()}`);
console.log(`  Largest   https://stellar.expert/explorer/public/tx/${night.hash}\n`);
console.log(`On $1,000,000 that is $${count(million)} a night, or $${count(million * 365, 0)} a year at this rate.`);
console.log("In a pool that takes the shares as they are, it goes to the pool's backstop.");
