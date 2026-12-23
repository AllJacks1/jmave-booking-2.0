/**
 * Totals of a combined quotation: several trips of one service, each priced on
 * its own. Pure: only adds up what the engines returned. The result has the
 * shape of a single one, so totals, payables and card-fee rows read the same;
 * per-trip facts (days, hours, remarks) must come from the trips themselves.
 */
import type { SelfDriveResult } from "./self-drive";
import type { WithDriverResult } from "./with-driver";
import { PricingInputError, type PriceLine } from "./types";

type Result = SelfDriveResult | WithDriverResult;

/** Discounts with the same code become one row; remarks only make sense per trip. */
function mergeByCode(lines: PriceLine[]): PriceLine[] {
  const out = new Map<string, PriceLine>();
  for (const l of lines) {
    const seen = out.get(l.code);
    out.set(l.code, seen ? { ...seen, amount: seen.amount + l.amount, remark: "" } : { ...l });
  }
  return [...out.values()];
}

/** Adds up trips of one service. One trip returns it unchanged. */
export function combineResults(results: readonly Result[]): Result {
  const [first] = results;
  if (!first) throw new PricingInputError("A quotation needs at least one trip.");
  if (results.length === 1) return first;
  if (results.some((r) => r.service !== first.service)) throw new PricingInputError("All trips must be the same service.");
  const warnings = results.flatMap((r, i) => r.warnings.map((w) => `Trip ${i + 1}: ${w}`));

  if (first.service === "self_drive") {
    const rs = results as readonly SelfDriveResult[];
    const add = (f: (r: SelfDriveResult) => number) => rs.reduce((s, r) => s + f(r), 0);
    return {
      ...first,
      lines: rs.flatMap((r) => r.lines),
      subtotal: add((r) => r.subtotal),
      discounts: mergeByCode(rs.flatMap((r) => r.discounts)),
      total: add((r) => r.total),
      markup: add((r) => r.markup),
      withholdingTax: add((r) => r.withholdingTax),
      rentalPayable: add((r) => r.rentalPayable),
      standardRental: null,
      payable: {
        terminalFees: {
          rental: add((r) => r.payable.terminalFees.rental),
          reservation: add((r) => r.payable.terminalFees.reservation),
          deposit: add((r) => r.payable.terminalFees.deposit),
        },
        reservationFee: add((r) => r.payable.reservationFee),
        deliveryFee: add((r) => r.payable.deliveryFee),
        deposit: add((r) => r.payable.deposit),
        dueToday: add((r) => r.payable.dueToday),
        totalContractValue: add((r) => r.payable.totalContractValue),
        balanceOnRelease: add((r) => r.payable.balanceOnRelease),
      },
      warnings,
    };
  }
  const rs = results as readonly WithDriverResult[];
  const add = (f: (r: WithDriverResult) => number) => rs.reduce((s, r) => s + f(r), 0);
  return {
    ...first,
    lines: rs.flatMap((r) => r.lines),
    subtotal: add((r) => r.subtotal),
    discounts: mergeByCode(rs.flatMap((r) => r.discounts)),
    total: add((r) => r.total),
    terminalFees: { rental: add((r) => r.terminalFees.rental), reservation: add((r) => r.terminalFees.reservation) },
    markup: add((r) => r.markup),
    grandTotal: add((r) => r.grandTotal),
    withholdingTax: add((r) => r.withholdingTax),
    amountPayable: add((r) => r.amountPayable),
    payable: {
      reservationFee: add((r) => r.payable.reservationFee),
      dueToday: add((r) => r.payable.dueToday),
      balanceOnRelease: add((r) => r.payable.balanceOnRelease),
    },
    warnings,
  };
}
