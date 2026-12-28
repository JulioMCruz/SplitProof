// Copies the share counts of the real stocks from Robinhood Chain to the registry on testnet:
// `npm run report`. REPORTER_SECRET has to belong to one of its reporters.

import { report } from "./reporter.ts";

await report(process.env.REPORTER_SECRET, console.log);
