import { describe, expect, it } from "vitest";
import { EXPECTED_RATE_CARD_V1 } from "@/lib/pricing";
import { manilaToUtc } from "@/lib/time";
import {
  clientResult,
  effectiveStatus,
  fmtAmount,
  fmtDateTime,
  fmtDayDate,
  fmtPhone,
  mealNote,
  pdfFileName,
  quoteText,
  sdPayable,
  totalsFor,
  vehicleLabel,
  wdDailyRate,
  wdPayableLabel,
  type QuoteDoc,
} from "./document";
import { newQuoteForm } from "./defaults";
import { priceQuote, upgradeStoredResult } from "./engine";
import { SD2_FORM, WD1_FORM } from "./fixtures";
import { quoteFormSchema, upgradeStoredForm } from "./schema";
import { proposalRemarks } from "./terms";

const BUSINESS = {
  name: "J-MaVe Cars",
  address: "Door 8, KM 5, JP Laurel Bajada, Davao City",
  mobile: "+639190737627",
  landline: "+63822820843",
  email: "jmavevc@gmail.com",
};
const ctx = { card: EXPECTED_RATE_CARD_V1, holidays: [], client: null, vehicle: null };

function doc(formInput: unknown, extra: Partial<QuoteDoc> = {}): QuoteDoc {
  const form = quoteFormSchema.parse(formInput);
  const priced = priceQuote(form, ctx);
  return {
    number: "QTN-2026-929",
    kind: "formal",
    service: form.service,
    status: "issued",
    issuedAt: manilaToUtc("2026-11-23", "11:30"),
    validUntil: manilaToUtc("2026-11-24", "11:30"),
    startAt: priced.startAt,
    endAt: priced.endAt,
    business: BUSINESS,
    consultantName: "Sam",
    clientName: "Juan Dela Cruz",
    clientFbName: null,
    vehicleLabel: vehicleLabel("Wigo", priced.bodyType, priced.category),
    bodyLabel: "Compact",
    categoryLabel: null,
    form,
    result: priced.result,
    ...extra,
  };
}

describe("SD-2 through the quotation form", () => {
  it("prices exactly as pricing.md", () => {
    const r = doc(SD2_FORM).result;
    if (r.service !== "self_drive") throw new Error("wrong service");
    expect(r.lines.map((l) => [l.code, l.amount])).toEqual([
      ["rental", 158000],
      ["carwash", 20000],
      ["delivery_fee", 49000],
    ]);
    expect(r.subtotal).toBe(227000);
    expect(r.discounts.map((l) => l.amount)).toEqual([-7900]);
    expect(r.total).toBe(219100);
    expect(r.payable.totalContractValue).toBe(419100);
    expect(r.payable.dueToday).toBe(99000);
    expect(r.payable.balanceOnRelease).toBe(320100);
  });

  it("copy text matches the brief exactly", () => {
    expect(quoteText(doc(SD2_FORM))).toBe(
      [
        "J-MaVe Cars — QTN-2026-929",
        "Self-Drive · Wigo (Compact) · Nov 22, 11:30 AM – Nov 23, 11:30 AM",
        "1,580.00  Rental rate (1 day)",
        "  200.00  Carwash",
        "  490.00  Delivery fee",
        "  -79.00  New client discount",
        "--------",
        "2,191.00  Rental total",
        "2,000.00  Refundable deposit",
        "Valid until Nov 24, 2026 11:30 AM",
      ].join("\n"),
    );
  });

  it("estimate text has no number", () => {
    const t = quoteText(doc(SD2_FORM, { number: null, kind: "quick" }));
    expect(t.split("\n")[0]).toBe("J-MaVe Cars — ESTIMATE");
    expect(t).toContain("Estimate only.");
  });
});

describe("WD-1 through the quotation form", () => {
  it("grand total 7,100 and the text ends with the total", () => {
    const d = doc(WD1_FORM, { number: "QTN-WD2026-119" });
    expect(d.result.service === "with_driver" && d.result.grandTotal).toBe(710000);
    const t = quoteText(d);
    // With Driver copy text: totals only, no charge lines.
    expect(t).toContain("7,100.00  Sub total");
    expect(t).toContain("7,100.00  Grand total");
    expect(t).not.toContain("Service fee");
    expect(t.split("\n")[1]).toBe("With Driver · Wigo (SUV Primo) · Nov 25, 8:30 AM – Nov 25, 6:30 PM");
  });

  it("mark-up switch adds the % for a corporate client (WD-5)", () => {
    const form = quoteFormSchema.parse({ ...WD1_FORM, markupOn: true, markupPct: 10 });
    const p = priceQuote(form, { ...ctx, client: { firstRentalAt: null, clientType: "corporate" } });
    expect(p.total).toBe(781000);
  });

  it("mark-up applies to an individual too, and only when switched on", () => {
    expect(priceQuote(quoteFormSchema.parse({ ...WD1_FORM, clientType: "individual", markupOn: true, markupPct: 10 }), ctx).total).toBe(781000);
    expect(priceQuote(quoteFormSchema.parse({ ...WD1_FORM, clientType: "individual", markupOn: false, markupPct: 10 }), ctx).total).toBe(710000);
  });
});

describe("With Driver mark-up and withholding tax on the client copy", () => {
  it("mark-up is folded into the rental line and sub total, never shown", () => {
    const d = doc({ ...WD1_FORM, markupOn: true, markupPct: 10 });
    const t = quoteText(d);
    expect(t.toLowerCase()).not.toContain("mark-up");
    expect(t).toContain("7,810.00  Sub total");
    expect(t).toContain("7,810.00  Grand total");
    expect(wdDailyRate(d)).toBe(781000);

    const raw = d.result;
    const c = clientResult(raw);
    if (raw.service !== "with_driver" || c.service !== "with_driver") throw new Error("with-driver expected");
    expect(c.markup).toBe(0);
    expect(c.lines.reduce((s, l) => s + l.amount, 0)).toBe(c.subtotal);
    expect(c.lines.find((l) => l.code === "rental")!.amount).toBe(raw.lines.find((l) => l.code === "rental")!.amount + raw.markup);
    expect(c.grandTotal).toBe(raw.grandTotal);
    expect(clientResult(c)).toEqual(c);
  });

  it("2% withholding tax: deducted under the grand total, amount payable highlighted", () => {
    const d = doc({ ...WD1_FORM, markupOn: true, markupPct: 10, withholdingTax: true });
    const t = quoteText(d);
    expect(t).toContain("7,810.00  Grand total");
    expect(t).toContain("-156.20  Less 2% withholding tax");
    expect(t).toContain("7,653.80  Amount payable");
    expect(wdPayableLabel(d)).toBe("Amount payable");
    expect(wdPayableLabel(doc(WD1_FORM))).toBe("Grand total");
  });
});

describe("stored data saved before the mark-up switch", () => {
  it("legacy corporateMarkupPct turns the switch on, except for individual clients", () => {
    const legacy = quoteFormSchema.parse(upgradeStoredForm({ ...WD1_FORM, clientType: "auto", corporateMarkupPct: 10 }));
    expect(legacy).toMatchObject({ markupOn: true, markupPct: 10, withholdingTax: false });
    expect(legacy).not.toHaveProperty("corporateMarkupPct");
    expect(quoteFormSchema.parse(upgradeStoredForm({ ...WD1_FORM, clientType: "individual", corporateMarkupPct: 10 })).markupOn).toBe(false);
    expect(quoteFormSchema.parse(upgradeStoredForm({ ...WD1_FORM, corporateMarkupPct: 0 })).markupOn).toBe(false);
  });

  it("legacy auto client type follows the stored result: no mark-up applied = switch off", () => {
    const form = { ...WD1_FORM, clientType: "auto", corporateMarkupPct: 10 };
    expect(quoteFormSchema.parse(upgradeStoredForm(form, { service: "with_driver", corporateMarkup: 0 })).markupOn).toBe(false);
    expect(quoteFormSchema.parse(upgradeStoredForm(form, { service: "with_driver", corporateMarkup: 71000 })).markupOn).toBe(true);
  });

  it("legacy result with corporateMarkup gains markup, no withholding tax", () => {
    const r = doc({ ...WD1_FORM, markupOn: true, markupPct: 10 }).result;
    if (r.service !== "with_driver") throw new Error("with-driver expected");
    const legacyInputs: Record<string, unknown> = { ...r.inputs, corporateMarkupBps: r.inputs.markupBps };
    delete legacyInputs.markupBps;
    delete legacyInputs.withholdingTax;
    const legacy: Record<string, unknown> = { ...r, inputs: legacyInputs, corporateMarkup: r.markup };
    for (const k of ["markup", "withholdingTax", "amountPayable"]) delete legacy[k];
    const up = upgradeStoredResult(legacy);
    expect(up).toEqual(r);
  });
});

describe("form → engine mapping", () => {
  it("repeat: auto uses the client's history; no client = new", () => {
    const form = quoteFormSchema.parse({ ...SD2_FORM, repeat: "auto" });
    expect(priceQuote(form, ctx).clientIsRepeat).toBe(false);
    expect(priceQuote(form, { ...ctx, client: { firstRentalAt: new Date(), clientType: "individual" } }).clientIsRepeat).toBe(true);
    expect(priceQuote(quoteFormSchema.parse({ ...SD2_FORM, repeat: "repeat" }), ctx).result.discounts).toEqual([]);
  });

  it("reservation fee switch: off asks for no RF and moves it into the balance on release", () => {
    const on = doc(SD2_FORM).result;
    const off = doc({ ...SD2_FORM, withReservationFee: false }).result;
    if (on.service !== "self_drive" || off.service !== "self_drive") throw new Error("self-drive expected");
    expect(on.payable.reservationFee).toBe(50000);
    expect(off.payable.reservationFee).toBe(0);
    expect(off.total).toBe(on.total);
    expect(off.payable.totalContractValue).toBe(on.payable.totalContractValue);
    expect(off.payable.balanceOnRelease).toBe(on.payable.balanceOnRelease + 50000);
    expect(sdPayable({ result: off })!.map((r) => r.label)).not.toContain("Reservation fee (today)");
  });

  it("quick quotations default to repeat client and no reservation fee; formal keeps RF on", () => {
    const fuel = { gasoline: 6000, premium: 6500, diesel: 5800 };
    const quick = newQuoteForm("quick", fuel);
    expect(quick).toMatchObject({ repeat: "repeat", withReservationFee: false });
    expect(newQuoteForm("formal", fuel)).toMatchObject({ repeat: "auto", withReservationFee: true });
    expect(quoteFormSchema.parse({ ...SD2_FORM, withReservationFee: undefined }).withReservationFee).toBe(true);
  });

  it("vehicle body type and fuel win over the form", () => {
    const form = quoteFormSchema.parse({ ...SD2_FORM, bodyType: "sedan", category: "primo" });
    const p = priceQuote(form, { ...ctx, vehicle: { bodyType: "compact", fuelType: "premium" } });
    expect(p.bodyType).toBe("compact");
    expect(p.category).toBeNull();
    expect(p.result.service === "self_drive" && p.result.inputs.fuelType).toBe("premium");
  });

  it("manual schedule overrides the dates", () => {
    const form = quoteFormSchema.parse({ ...SD2_FORM, scheduleMode: "manual", days: 3, hoursTier: 24 });
    expect(priceQuote(form, ctx).result.lines[0].amount).toBe(158000 * 3);
  });

  it("auto OT slot from an evening release", () => {
    const form = quoteFormSchema.parse({ ...SD2_FORM, startTime: "20:00", endTime: "20:00" });
    expect(priceQuote(form, ctx).result.lines.some((l) => l.code === "ot_premium" && l.amount === 50000)).toBe(true);
  });
});

describe("helpers", () => {
  it("effective status: issued past valid_until is expired", () => {
    const now = new Date("2026-11-24T00:00:00Z");
    expect(effectiveStatus({ status: "issued", validUntil: new Date("2026-11-23T00:00:00Z") }, now)).toBe("expired");
    expect(effectiveStatus({ status: "issued", validUntil: new Date("2026-11-25T00:00:00Z") }, now)).toBe("issued");
    expect(effectiveStatus({ status: "lost", validUntil: new Date("2026-11-23T00:00:00Z") }, now)).toBe("lost");
  });

  it("formats", () => {
    expect(fmtAmount(-7900)).toBe("-79.00");
    expect(fmtAmount(12345678)).toBe("123,456.78");
    expect(fmtDateTime(manilaToUtc("2026-11-24", "00:05"))).toBe("Nov 24, 2026 12:05 AM");
    expect(fmtDateTime(manilaToUtc("2026-11-24", "12:00"))).toBe("Nov 24, 2026 12:00 PM");
    expect(fmtPhone("+639190737627")).toBe("0919 073 7627");
    expect(fmtPhone("+63822820843")).toBe("(082) 282-0843");
  });

  it("PDF file names (quote-documents.md §4)", () => {
    expect(pdfFileName({ number: "QTN-2026-929", clientName: "Juan Dela Cruz", issuedAt: null })).toBe(
      "QTN-2026-929_Juan-Dela-Cruz.pdf",
    );
    expect(pdfFileName({ number: "QTN-2026-929", clientName: "José Peña-Ñoño Jr.", issuedAt: null })).toBe(
      "QTN-2026-929_Jose-Pena-Nono-Jr.pdf",
    );
    expect(pdfFileName({ number: null, clientName: null, issuedAt: manilaToUtc("2026-11-23", "10:30") })).toBe(
      "Estimate_2026-11-23_1030.pdf",
    );
  });
});

describe("fmtDayDate", () => {
  it("adds the Manila weekday", () => {
    // 2026-12-04 00:30 Manila is still Thursday 16:30 UTC.
    expect(fmtDayDate(manilaToUtc("2026-12-04", "00:30"))).toBe("Fri, Dec 4, 2026");
  });
});

describe("Self-Drive custom pricing on the client copy", () => {
  const FORM = { ...SD2_FORM, sdDiscount: 10000, sdMarkupOn: true, sdMarkupPct: 10, sdWithholdingTax: true };

  it("mark-up is folded in and never shown, not even through a discount remark", () => {
    const raw = doc(FORM).result;
    const c = clientResult(raw);
    if (raw.service !== "self_drive" || c.service !== "self_drive") throw new Error("self-drive expected");
    expect(raw.markup).toBeGreaterThan(0);
    expect(c.markup).toBe(0);
    expect([...c.lines, ...c.discounts].reduce((s, l) => s + l.amount, 0)).toBe(c.total);
    expect(c.total).toBe(raw.total);
    expect(c.discounts.find((d) => d.code === "new_client")?.remark).toBe("5%");
    expect(clientResult(c)).toEqual(c);
    const t = quoteText(doc(FORM));
    expect(t.toLowerCase()).not.toContain("mark-up");
    expect(t).toContain(`${fmtAmount(c.lines[0].amount)}  Rental rate (1 day)`);
    expect(t).toContain("Less 5% withholding tax");
    expect(t).toContain(`${fmtAmount(raw.rentalPayable)}  Rental payable`);
    expect(totalsFor({ result: raw })).toEqual(totalsFor({ result: c }));
  });

  it("the client result drops the standard rate behind a custom one", () => {
    const raw = doc({ ...SD2_FORM, customRateOn: true, customRate: 100000 }).result;
    const c = clientResult(raw);
    expect(raw.service === "self_drive" && raw.standardRental).toBe(158000);
    expect(c.service === "self_drive" && c.standardRental).toBeNull();
    expect(c.lines[0].amount).toBe(100000);
  });

  it("With Driver values on an old form do not touch a Self-Drive price", () => {
    const r = doc({ ...SD2_FORM, discount: 50000, markupOn: true, markupPct: 10, withholdingTax: true }).result;
    expect(r).toEqual(doc(SD2_FORM).result);
  });

  it("results saved before custom pricing read as having none", () => {
    const r = doc(SD2_FORM).result;
    const legacy: Record<string, unknown> = { ...r, inputs: { ...r.inputs } };
    for (const k of ["markup", "withholdingTax", "rentalPayable", "standardRental"]) delete legacy[k];
    for (const k of ["customRate", "customRatePer", "discount", "markupBps", "withholdingTax"]) delete (legacy.inputs as Record<string, unknown>)[k];
    expect(upgradeStoredResult(legacy)).toEqual(r);
  });
});

describe("driver's meal on client documents", () => {
  it("new forms take it from the hours; older forms keep the typed amount", () => {
    const fuel = { gasoline: 6000, premium: 6500, diesel: 5800 };
    expect(newQuoteForm("quick", fuel).mealMode).toBe("auto");
    expect(quoteFormSchema.parse(WD1_FORM).mealMode).toBe("manual");
  });

  it("printed as a sentence in the copy text and the formal remarks; none without a meal", () => {
    const d = doc({ ...WD1_FORM, wdDays: 3, mealMode: "auto" });
    const note = "Total includes the driver's meal: ₱200.00 × 3 days = ₱600.00.";
    expect(mealNote(d)).toBe(note);
    expect(quoteText(d)).toContain(note);
    expect(proposalRemarks(d)).toContain(note);
    expect(mealNote(doc({ ...WD1_FORM, mealPerDay: 0 }))).toBeNull();
    expect(mealNote(doc(SD2_FORM))).toBeNull();
  });
});
