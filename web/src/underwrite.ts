import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { units } from "./exit-model.ts";
import type { TestTicket } from "./ticket.ts";

const integer = (value: bigint | number) => nativeToScVal(BigInt(value), { type: "i128" });
const map = (fields: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((key) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val: fields[key] })),
  );

// Use the raw observation, without the issuer's proposed limit or derived fields.
export function marketBook(p: TestTicket["file"]["proposal"]) {
  const b = p.book;
  return map({
    ledger: nativeToScVal(p.ledger, { type: "u32" }),
    pool: Address.fromString(p.intent.pool).toScVal(),
    cf: integer(b.collateralFactor),
    lf: integer(b.liabilityFactor),
    positions: xdr.ScVal.scvVec(
      b.positions.map((r) =>
        map({
          account: Address.fromString(r.account).toScVal(),
          debt: integer(units(r.debt)),
          quote: integer(units(r.quote)),
          xlm: integer(units(r.xlm)),
        }),
      ),
    ),
    together: integer(units(b.together)),
    xlm: integer(units(b.xlmPrice)),
    usd: integer(units(b.usdcPrice)),
  });
}
