import css from "./pool-widget.css?inline";
import { STOCKS } from "./stocks.ts";
import { compareRequest, defaultInputs, observe, quote, type Observation, type Quote } from "./pool-quote.ts";
import { factor, reportDeadline, MAX_AGE } from "./watch.ts";
import market from "./market-snapshot.json" with { type: "json" };
import { debt, usd } from "./demand.ts";

const stamp = (time: number | null) => time && time > 0 && time <= 253402300799 ? new Date(time*1000).toISOString().slice(0,19).replace("T"," ") + " UTC" : "—";
const money = (cents: string | null) => cents === null ? "—" :
  "$" + (BigInt(cents)/100n).toLocaleString("en-US") + "." + cents.padStart(2,"0").slice(-2);

export class PoolQuote extends HTMLElement {
  private root = this.attachShadow({mode:"open"});
  private data?: Observation;
  private current?: Quote;
  private serial = 0;
  private timer?: number;

  private el<T extends HTMLElement = HTMLElement>(id: string) {
    return this.root.getElementById(id) as T;
  }
  private field(id: string) { return this.el<HTMLInputElement>(id).value; }

  private report(q: Quote) {
    return {...q, advisoryOnly:true, poolCalled:false, maxPriceAgeSeconds:Number(this.field("age")),
      comparison:compareRequest(q,this.field("requested"))};
  }

  connectedCallback() {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    this.root.adoptedStyleSheets = [sheet];
    this.root.innerHTML = `
      <section aria-label="Collateral estimate">
        <header><b>Collateral estimate</b><span>Stellar testnet · Read only</span></header>
        <div class="fields">
          <label>Asset<select id="asset"></select></label>
          <label>Tokens<input id="tokens" inputmode="decimal"></label>
          <label>LTV (%)<input id="ltv" inputmode="decimal"></label>
          <label>Debt (USD)<input id="debt" inputmode="decimal"></label>
        </div>
        <div class="review">
          <label>Requested increase (USD)<input id="requested" inputmode="decimal" value="2000"></label>
          <label>Maximum price age<select id="age"><option value="300">5 minutes</option><option value="1800">30 minutes</option><option value="86400">24 hours</option></select></label>
          <div id="outcome" role="status"></div>
        </div>
        <div class="values" id="values">
          <div>Collateral<b id="collateral">—</b></div>
          <div>Loan limit<b id="limit">—</b></div>
          <div>Additional capacity<b id="available">—</b></div>
        </div>
        <p role="status" id="reason"></p>
        <p id="price-age"></p>
        <footer><button id="refresh" type="button">Refresh quote</button>
          <button id="save" type="button" disabled>Download JSON ↓</button></footer>
        <dl>
          <div><dt>Source shares / token</dt><dd id="source"></dd></div>
          <div><dt>Registry shares / token</dt><dd id="copy"></dd></div>
          <div><dt>Testnet price / token</dt><dd id="price"></dd></div>
          <div><dt>Registry confirmed</dt><dd id="checked"></dd></div>
          <div><dt>Price published</dt><dd id="priced"></dd></div>
          <div><dt>Read started</dt><dd id="read"></dd></div>
        </dl>
        <small id="validity"></small>
        <small id="demand"></small>
        <small>Assumed loan-to-value ratio. Estimates expire within 60 seconds. Pool liquidity, fees and approval are separate.</small>
      </section>`;
    const select = this.el<HTMLSelectElement>("asset");
    for (const s of STOCKS) select.add(new Option(s.symbol,s.symbol));
    select.value = this.getAttribute("symbol") ?? "QQQ";
    select.onchange = () => void this.refresh();
    for (const [name, fallback] of Object.entries(defaultInputs)) {
      const input = this.el<HTMLInputElement>(name);
      input.value = this.getAttribute(name) ?? fallback;
      input.oninput = () => this.draw();
    }
    this.el("requested").oninput = () => this.draw();
    this.el("age").onchange = () => this.draw();
    this.el("refresh").onclick = () => void this.refresh();
    this.el("save").onclick = () => {
      this.draw();
      if (!this.current || compareRequest(this.current,this.field("requested")).state==="invalid") return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(this.report(this.current),null,2)],{ type:"application/json" }));
      a.download = this.current.symbol + "-splitproof.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href),1000);
    };
    void this.refresh();
  }

  disconnectedCallback() {
    this.serial++;
    clearTimeout(this.timer);
  }

  loadExample(symbol:string,example:{tokens:string;debt:string;ltv:string;requested:string}) {
    for(const name of ["tokens","debt","ltv","requested"] as const) this.el<HTMLInputElement>(name).value=example[name];
    this.el<HTMLSelectElement>("age").value="300";
    this.selectAsset(symbol);
  }

  selectAsset(symbol:string) {
    if (!STOCKS.some(s=>s.symbol===symbol)) return;
    this.el<HTMLSelectElement>("asset").value = symbol;
    this.el("asset").focus({preventScroll:true});
    void this.refresh();
  }

  async refresh() {
    const id = ++this.serial;
    clearTimeout(this.timer);
    this.data = undefined;
    this.el<HTMLButtonElement>("refresh").disabled = true;
    this.draw("Reading source, registry and oracle…");
    try {
      const observation = await observe(this.field("asset"));
      if (id !== this.serial) return;
      this.data = observation;
      this.draw();
    } catch {
      if (id === this.serial) this.draw("Hold · Incomplete data. Refresh before quoting.");
    } finally {
      if (id === this.serial) this.el<HTMLButtonElement>("refresh").disabled = false;
    }
  }

  private draw(message = "Hold · Refresh before quoting.") {
    clearTimeout(this.timer);
    const symbol = this.field("asset");
    const row = market.rows.find(r => r.symbol === symbol);
    const q = this.data && quote(this.data, {
      tokens:this.field("tokens"), ltv:this.field("ltv"), debt:this.field("debt")
    }, undefined, Number(this.field("age")));
    this.current = q;
    const review=q && compareRequest(q,this.field("requested"));
    const outcome=this.el("outcome");
    outcome.dataset.review=review?.state ?? "hold";
    outcome.textContent=!review ? "Capacity unavailable" : review.state==="hold" ? "Estimate withheld · No pool called" :
      review.state==="invalid" ? "Enter a positive USD amount with up to two decimals." :
      review.state==="above" ? money(review.differenceCents)+" above estimated capacity" :
      "Within estimate · "+money(review.differenceCents)+" remaining";
    const values: Record<string,string> = {
      collateral:money(q?.collateralCents ?? null), limit:money(q?.limitCents ?? null),
      available:money(q?.availableCents ?? null), source:q?.reading.source ?? "—", copy:q?.reading.registry ?? "—",
      price:q?.priceUnits && BigInt(q.priceUnits)>0n ? "$" + factor(BigInt(q.priceUnits)*10n**11n) : "—",
      "price-age":q?.priceAt && q.observed >= q.priceAt ?
        "Price age at read · "+Math.floor((q.observed-q.priceAt)/60)+" min "+(q.observed-q.priceAt)%60+" s" : "",
      checked:stamp(q?.reading.checkedAt ?? null), priced:stamp(q?.priceAt ?? null), read:stamp(q?.observed ?? null),
      reason:q ? (q.state === "hold" ? "Estimate on hold · " : "") + q.reason : message,
      validity:symbol + " · Count age limit 6h" +
        (q?.reading.checkedAt ? " · Hold if unconfirmed at " + stamp(reportDeadline(q.reading.checkedAt)) + " · Hard expiry " + stamp(q.reading.checkedAt + MAX_AGE) : "") +
        (symbol === "QQQ" ? ". The reverse-split test uses 60s instead." : "."),
      demand:row ? usd(debt(row)) + " borrowed against " + symbol + " in " + row.loans.length +
        (row.loans.length === 1 ? " Morpho market" : " Morpho markets") + " on Robinhood Chain · " + market.until.slice(0,10) + ". External market data only."
        : "No borrowing recorded for this asset in the saved Morpho sample."
    };
    for (const [key,value] of Object.entries(values)) this.el(key).textContent = value;
    this.el("values").dataset.state = q?.state ?? "hold";
    this.el<HTMLButtonElement>("save").disabled = !q || review?.state==="invalid";
    if (q?.expiresAt && q.expiresAt * 1000 > Date.now()) {
      this.timer = window.setTimeout(() => this.draw(), q.expiresAt * 1000 - Date.now() + 10);
    }
    this.dispatchEvent(new CustomEvent("splitproof-quote", {bubbles:true, composed:true,
      detail:q ? structuredClone(this.report(q)) : {symbol,state:"hold",advisoryOnly:true,poolCalled:false,availableCents:null,reason:message}}));
  }
}

if (!customElements.get("splitproof-quote")) customElements.define("splitproof-quote",PoolQuote);
