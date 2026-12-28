// Looks after the live oracle on testnet: `npm run keep`. It needs no key. For another SplitProof, give
// its address and its registry's. It fails when a stock needs its guardian, so that whoever runs it on
// a schedule gets to know.

import { lookAfter } from "./keeper.ts";

const [oracle, registry] = process.argv.slice(2);
if ((await lookAfter(console.log, oracle, registry)) > 0) process.exitCode = 1;
