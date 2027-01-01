import { compareRow, parseGrid, parityHash } from "./parity.ts";
import sample from "./blend-depth-sample.json" with {type:"json"};
import { decimal } from "../../sdk/src/exit-model.ts";
import "./parity.css";

const run = document.querySelector<HTMLButtonElement>("#parity-run")!;
const status = document.querySelector("#parity-status")!;
const body = document.querySelector("#parity-rows")!;
run.onclick = async () => {
  run.disabled = true;
  body.replaceChildren();
  status.textContent = "Checking the WASM output file…";
  try {
    const res = await fetch("/parity.csv");
    if (!res.ok) throw Error("Reference unavailable");
    const raw = await res.arrayBuffer();
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)),v=>v.toString(16).padStart(2,"0")).join("");
    if(hash!==parityHash) throw Error("Unexpected reference file");
    const rows = parseGrid(new TextDecoder().decode(raw));
    const show = new Set([0,3738,3739,3800,3801,3845,3846,10000]);
    for (const [i,row] of rows.entries()) {
      const z = compareRow(sample.book,i,row);
      if (show.has(i)) {
        const tr=document.createElement("tr");
        for (const t of [(i/100).toFixed(2)+"%",decimal(z.ceiling),decimal(row[3]),
          z.group===0n ? "Group" : z.ceiling===z.funded ? "Bid" : "Account"]) {
          const cell=document.createElement("td"); cell.textContent=t;tr.append(cell);
        }
        body.append(tr);
      }
      if(i%500===0) {
        status.textContent="Checked "+(i+1).toLocaleString("en-US")+" of 10,001";
        await new Promise<void>(resolve=>setTimeout(resolve,0));
      }
    }
    status.textContent="10,001 of 10,001 match · 40,004 exact integer comparisons";
  } catch(e) { status.textContent="Check failed · "+(e instanceof Error?e.message:"Try again"); }
  finally {run.disabled=false;}
};
