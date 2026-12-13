/**
 * Sales line money, the way pharma / FMCG distributor invoices in Pakistan work it out.
 * Shared by the order/invoice form (live preview) and the server (what is saved), so both always agree.
 *
 *   T.P (trade price)  per piece, from the item (editable on the line)
 *   Net Rate           = T.P − Disc %
 *   Value              = Qty × Net Rate                 (Bonus pieces are free: never charged)
 *   Sale Tax           = Value × Sale Tax %             (per item; most medicines are 0%)
 *   AWH Tax            = (Value + Sale Tax) × AWH %      (advance income tax collected from the shop, per customer)
 *   Net Amount         = Value + Sale Tax + AWH Tax
 *   Total Stock        = Qty + Bonus                     (pieces that leave the godown)
 */

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

export type LineInput = { qty: number; tp: number; discPct?: number; taxPct?: number; awhPct?: number; bonus?: number };

export type LinePrice = {
  netRate: number;
  /** Qty × T.P, before discount. */
  gross: number;
  discount: number;
  /** Qty × Net Rate. */
  value: number;
  tax: number;
  awh: number;
  /** What the shop pays for this line. */
  amount: number;
  /** amount ÷ qty: the effective price per piece (stored as the line's `rate`). */
  rate: number;
  totalStock: number;
};

export function priceLine({ qty, tp, discPct = 0, taxPct = 0, awhPct = 0, bonus = 0 }: LineInput): LinePrice {
  const q = Math.max(0, qty || 0);
  const netRate = round4((tp || 0) * (1 - (discPct || 0) / 100));
  const gross = round2(q * (tp || 0));
  const value = round2(q * netRate);
  const tax = round2((value * (taxPct || 0)) / 100);
  const awh = round2(((value + tax) * (awhPct || 0)) / 100);
  const amount = round2(value + tax + awh);
  return {
    netRate,
    gross,
    discount: round2(gross - value),
    value,
    tax,
    awh,
    amount,
    rate: q ? round4(amount / q) : round4(netRate * (1 + (taxPct || 0) / 100) * (1 + (awhPct || 0) / 100)),
    totalStock: q + Math.max(0, bonus || 0),
  };
}

/** Percent sanity: 0–100. */
export const isPct = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
