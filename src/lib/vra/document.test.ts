import { describe, expect, it } from "vitest";
import { buildVraDoc, columnOf, vraFileName } from "./document";
import { vraInput as input } from "./fixtures";

const at = (iso: string) => new Date(iso);
const notYet = { at: null, odometerKm: null, fuelEighths: null, inspector: null, delivery: false, notes: null };

describe("buildVraDoc", () => {
  it("mileage: allowance × billed days, actual from the odometers", () => {
    const d = buildVraDoc(input());
    expect(d.mileage).toEqual({ allowanceKm: 150, actualKm: 180, excessKm: 30 });
  });

  it("With Driver has no mileage allowance", () => {
    const d = buildVraDoc(input({ booking: { ...input().booking, service: "with_driver" } }));
    expect(d.mileage.allowanceKm).toBeNull();
    expect(d.mileage.excessKm).toBeNull();
  });

  it("puts quoted charges on the paper rows, under Releasing", () => {
    const d = buildVraDoc(input());
    expect(d.rows.rental).toMatchObject({ releasing: 158_000, returning: null });
    expect(d.rows.carwash.releasing).toBe(20_000);
    expect(d.rows.cdw.releasing).toBeNull();
    expect(d.rentalRate).toBe(158_000);
  });

  it("the reservation fee row shows the RF paid; TOC leaves it out", () => {
    const d = buildVraDoc(input());
    expect(d.rows.reservation.releasing).toBe(50_000);
    expect(d.totals.turnover).toBe(178_000);
    // (TOC − RF) + DEPOSIT = (178,000 − 50,000) + 200,000
    expect(d.totals.cashOnRelease).toBe(328_000);
  });

  it("charges added after release go under Returning; unmatched ones also list as other expenses", () => {
    const d = buildVraDoc(input());
    expect(d.rows.other).toMatchObject({ releasing: null, returning: 5_000, detail: "Toll reimbursement" });
    expect(d.otherExpenses).toEqual([{ label: "Toll reimbursement", amount: 5_000 }]);
  });

  it("additional charges: quantity × rate = amount", () => {
    const d = buildVraDoc(input());
    expect(d.additional.find((a) => a.label === "Excess Mileage")).toMatchObject({ qty: "30", rate: 500, amount: 15_000 });
    expect(d.additional.find((a) => a.label === "Damage Cost")?.amount).toBeNull();
  });

  it("late return: hours from amount ÷ hourly rate", () => {
    const late = { kind: "extension", code: "check_in_late_return", label: "Late return", amount: 50_000, source: "check_in" as const, createdAt: at("2026-11-23T02:30:00Z") };
    const d = buildVraDoc(input({ charges: [...input().charges, late] }));
    expect(d.additional.find((a) => a.label === "Excess Hours")).toMatchObject({ qty: "2", rate: 25_000, amount: 50_000 });
    expect(d.rows.rentalExt1.returning).toBeNull();
  });

  it("extensions fill Rental Extension 1 and its coverage on the side they were added", () => {
    const base = input();
    const ext = { kind: "extension", code: "extension", label: "Extension · 24 h", amount: 100_000, source: "manual" as const, createdAt: at("2026-11-22T10:00:00Z") };
    const d = buildVraDoc(
      input({
        charges: [...base.charges, ext],
        extensions: [{ from: base.booking.endAt, to: at("2026-11-24T02:00:00Z"), at: at("2026-11-22T10:00:00Z") }],
        booking: { ...base.booking, endAt: at("2026-11-24T02:00:00Z") },
      }),
    );
    expect(d.rows.rentalExt1).toMatchObject({ releasing: null, returning: 100_000 });
    expect(d.coverage.ext1.returning).toEqual({ from: base.booking.endAt, to: at("2026-11-24T02:00:00Z") });
    // Rental coverage keeps the booked period, before the extension.
    expect(d.coverage.rental.releasing?.to).toEqual(base.booking.endAt);
  });

  it("before release every charge is on the Releasing side", () => {
    const d = buildVraDoc(input({ release: notYet, return: notYet }));
    expect(d.rows.other).toMatchObject({ releasing: 5_000, returning: null });
    expect(d.coverage.rental.returning).toBeNull();
  });

  it("collections on the paper columns: card and other under Bank; voided payments ignored", () => {
    const d = buildVraDoc(
      input({
        payments: [...input().payments, { type: "rental", direction: "in", method: "paymaya", amount: 1_000, paidAt: at("2026-11-23T02:41:00Z"), voided: false }],
      }),
    );
    expect(d.collections.reservation.gcash).toBe(50_000);
    expect(d.collections.releasing).toMatchObject({ cash: 128_000, bank: 0, total: 128_000 });
    expect(d.collections.returning).toMatchObject({ bank: 10_000, paymaya: 1_000, total: 11_000 });
    expect(d.collections.deposit.total).toBe(200_000);
    expect(columnOf("other")).toBe("bank");
  });

  it("deposit falls back to the quoted deposit before it is collected", () => {
    const d = buildVraDoc(input({ payments: input().payments.slice(0, 1) }));
    expect(d.totals.deposit).toBe(200_000);
  });

  it("Total Due − Releasing = Returning − Deposit = Remaining (negative: return to client)", () => {
    const d = buildVraDoc(input());
    // charges 158,000 + 20,000 (releasing) + 5,000 (returning) + 15,000 (excess) = 198,000
    expect(d.overview).toEqual({ totalDue: 198_000, releasingAmount: 178_000, returningAmount: 20_000, deposit: 200_000, remainingBalance: -180_000 });
    expect(d.overview.totalDue).toBe(d.ledger.charges);
  });

  it("With Driver mark-up folds into the rental row; 2% withholding goes on Other Charges, not Discount", () => {
    const q = (code: string, label: string, amount: number) => ({ kind: "quoted", code, label, amount, source: "quote" as const, createdAt: at("2026-11-20T02:00:00Z") });
    const d = buildVraDoc(input({ charges: [q("rental", "Rental rate", 158_000), q("markup", "Mark-up", 15_800), q("withholding_tax", "Less 2% withholding tax", -3_476)] }));
    expect(d.rows.rental.releasing).toBe(173_800);
    expect(d.rentalRate).toBe(173_800);
    expect(d.rows.discount.releasing).toBeNull();
    expect(d.rows.other).toMatchObject({ releasing: -3_476, detail: "Less 2% withholding tax" });
    expect(JSON.stringify(d.rows).toLowerCase()).not.toContain("mark-up");
  });

  it("file name", () => {
    expect(vraFileName(buildVraDoc(input()))).toBe("VRA2026001_QTN-2026-900.pdf");
  });
});
