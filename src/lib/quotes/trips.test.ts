import { describe, expect, it } from "vitest";
import { combineResults, EXPECTED_RATE_CARD_V1, type WithDriverResult } from "@/lib/pricing";
import { chargesFromQuoteResult } from "@/lib/bookings/charges";
import { clientResult, combinedTotals, mealNote, quoteText, tripAmount, type DocTrip, type QuoteDoc } from "./document";
import { priceTrips } from "./engine";
import { SD2_FORM, WD1_FORM } from "./fixtures";
import { quoteFormSchema, type QuoteFormInput } from "./schema";
import { proposalRemarks } from "./terms";
import { addTrip, removeTrip, storedTrips, tripBookingNumber, tripForms } from "./trips";

const ctx = { card: EXPECTED_RATE_CARD_V1, holidays: [], client: null, vehicle: null, terminalFeeBps: 350 };
const priced = (input: QuoteFormInput) => priceTrips(tripForms(quoteFormSchema.parse(input)), ctx);
const { extraTrips: _none, ...WD } = WD1_FORM;
void _none;

/** WD-1 plus a 3-day, 12h trip with its own discount; shared mark-up and tax. */
const WD_COMBINED: QuoteFormInput = {
  ...WD,
  reservationFee: 50000,
  markupOn: true,
  markupPct: 7.5,
  withholdingTax: true,
  extraTrips: [{ ...WD, startDate: "2026-12-01", endDate: "2026-12-01", endTime: "20:30", wdDays: 3, mealMode: "auto", discount: 12345, markupOn: false, withholdingTax: false, reservationFee: 99900 }],
};

function combinedDoc(input: QuoteFormInput): QuoteDoc {
  const forms = tripForms(quoteFormSchema.parse(input));
  const trips = priced(input).map(
    (p, i): DocTrip => ({ no: i + 1, startAt: p.startAt, endAt: p.endAt, vehicleLabel: "SUV Primo", vehicleName: null, bodyLabel: "SUV", categoryLabel: "Primo", form: forms[i], result: clientResult(p.result) }),
  );
  const { no: _no, ...first } = trips[0];
  void _no;
  return {
    ...first,
    number: "QTN-WD2026-119",
    kind: "formal",
    service: forms[0].service,
    status: "issued",
    issuedAt: null,
    validUntil: null,
    business: { name: "J-MaVe Cars", address: "", mobile: "", landline: "", email: "" },
    consultantName: null,
    clientName: null,
    clientFbName: null,
    trips,
    result: combineResults(trips.map((t) => t.result)),
  };
}

describe("trip forms", () => {
  it("shared fields come from trip 1; the reservation fee and rewards stay on trip 1", () => {
    const [a, b] = tripForms(quoteFormSchema.parse({ ...WD_COMBINED, rewardsMode: "discount", rewardsPoints: 500 }));
    expect(a).toMatchObject({ withReservationFee: true, rewardsMode: "discount" });
    expect(b).toMatchObject({ markupOn: true, markupPct: 7.5, withholdingTax: true, withReservationFee: false, rewardsMode: "none", discount: 12345, wdDays: 3 });
  });

  it("an ordinary form is one trip, and older stored forms have no extra trips", () => {
    expect(tripForms(quoteFormSchema.parse(WD1_FORM))).toHaveLength(1);
  });

  it("adding copies a trip and starts it when that trip ends", () => {
    const wd = addTrip({ ...WD, wdDays: 2 }, 0);
    expect(wd.extraTrips?.[0]).toMatchObject({ startDate: "2026-11-27", bodyType: "suv", wdDays: 2 });
    const sd = addTrip(addTrip(SD2_FORM, 0), 1);
    expect(sd.extraTrips?.map((t) => [t.startDate, t.endDate])).toEqual([["2026-11-23", "2026-11-24"], ["2026-11-24", "2026-11-25"]]);
    expect(addTrip({ ...SD2_FORM, endDate: "" }, 0).extraTrips).toHaveLength(1);
  });

  it("removing trip 1 promotes trip 2 but keeps the shared fields", () => {
    const next = removeTrip(WD_COMBINED, 0);
    expect(next).toMatchObject({ startDate: "2026-12-01", wdDays: 3, reservationFee: 50000, markupOn: true, withholdingTax: true, extraTrips: [] });
    expect(removeTrip(WD_COMBINED, 1).extraTrips).toEqual([]);
    expect(removeTrip(WD, 0)).toBe(WD);
  });

  it("at most 20 trips", () => {
    expect(quoteFormSchema.safeParse({ ...WD, extraTrips: Array.from({ length: 20 }, () => WD) }).success).toBe(false);
  });

  it("an engine error names its trip", () => {
    expect(() => priced({ ...SD2_FORM, extraTrips: [{ ...SD2_FORM, customRateOn: true }] })).toThrow("Trip 2: Enter the custom rental rate.");
  });
});

describe("combined totals", () => {
  it("With Driver: every total is the sum of the trips, one reservation fee", () => {
    const rs = priced(WD_COMBINED).map((p) => p.result);
    const c = combineResults(rs);
    if (c.service !== "with_driver") throw new Error("with-driver expected");
    const add = (f: (r: WithDriverResult) => number) => rs.reduce((s, r) => s + f(r as WithDriverResult), 0);
    expect(c.grandTotal).toBe(add((r) => r.grandTotal));
    expect(c.payable.reservationFee).toBe(50000);
    expect(c.payable.dueToday + c.payable.balanceOnRelease).toBe(c.amountPayable);
    expect(rs.flatMap(chargesFromQuoteResult).reduce((s, x) => s + x.amountCentavos, 0)).toBe(c.amountPayable);
  });

  it("Self-Drive: contract value adds up, deposits included", () => {
    const rs = priced({ ...SD2_FORM, sdMarkupOn: true, sdMarkupPct: 10, sdWithholdingTax: true, extraTrips: [{ ...SD2_FORM, bodyType: "sedan", category: "primo", sdDiscount: 5000 }] }).map((p) => p.result);
    const c = combineResults(rs);
    if (c.service !== "self_drive") throw new Error("self-drive expected");
    expect(c.payable.deposit).toBe(400000);
    expect(c.payable.dueToday + c.payable.balanceOnRelease).toBe(c.payable.totalContractValue);
    expect(rs.flatMap(chargesFromQuoteResult).reduce((s, x) => s + x.amountCentavos, 0)).toBe(c.payable.totalContractValue - c.payable.deposit);
  });

  it("trips of different services are refused", () => {
    expect(() => combineResults([priced(WD)[0].result, priced(SD2_FORM)[0].result])).toThrow("same service");
  });
});

describe("combined client documents", () => {
  it("trip amounts add up to the first total, and the mark-up never shows", () => {
    const d = combinedDoc(WD_COMBINED);
    const totals = combinedTotals(d);
    expect(d.trips!.reduce((s, t) => s + tripAmount(t), 0)).toBe(totals[0].amount);
    const t = quoteText(d);
    expect(t).toContain("With Driver · 2 trips");
    expect(t).toMatch(/Trip 2 · SUV Primo · Dec 1, 8:30 AM – Dec 3, 8:30 PM/);
    expect(t.toLowerCase()).not.toContain("mark-up");
    expect(mealNote(d)).toBe("Total includes the driver's meals: ₱700.00.");
  });

  it("Self-Drive trip amounts are net of discounts and add up to the rental total", () => {
    const d = combinedDoc({ ...SD2_FORM, extraTrips: [{ ...SD2_FORM, sdDiscount: 5000 }] });
    expect(combinedTotals(d)[0]).toMatchObject({ label: "Rental total", amount: d.trips!.reduce((s, t) => s + tripAmount(t), 0) });
  });

  it("formal remarks name mixed fuel terms", () => {
    const d = combinedDoc({ ...WD, extraTrips: [{ ...WD, pricingBasis: "renters_fuel" }] });
    expect(proposalRemarks(d)[0]).toContain("only on trips marked ALL IN PACKAGE");
  });
});

describe("stored trips", () => {
  it("reads back what was saved; no result = no trips", () => {
    const form = quoteFormSchema.parse(WD_COMBINED);
    const [a, b] = priced(WD_COMBINED);
    const row = {
      inputs: form,
      result: a.result,
      startAt: a.startAt,
      endAt: a.endAt,
      bodyType: a.bodyType,
      category: a.category,
      extraTrips: JSON.parse(JSON.stringify([{ result: b.result, startAt: b.startAt, endAt: b.endAt, bodyType: b.bodyType, category: b.category }])),
    };
    const trips = storedTrips(row);
    expect(trips.map((t) => t.no)).toEqual([1, 2]);
    expect(trips[1]).toMatchObject({ result: b.result, startAt: b.startAt, form: { wdDays: 3 } });
    expect(storedTrips({ ...row, result: null })).toEqual([]);
  });

  it("booking numbers carry the trip only when there are several", () => {
    expect(tripBookingNumber("QTN-2026-929", 1, 1)).toBe("QTN-2026-929");
    expect(tripBookingNumber("QTN-2026-929", 2, 3)).toBe("QTN-2026-929-2");
  });
});
