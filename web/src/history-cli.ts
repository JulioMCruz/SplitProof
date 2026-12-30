import { history, summarize } from "./qqq-history.ts";
import { readFile } from "node:fs/promises";
import { deepStrictEqual } from "node:assert";
if(process.argv[2]) deepStrictEqual(JSON.parse(await readFile(process.argv[2],"utf8")),history);
console.log(JSON.stringify(summarize(),null,2));
