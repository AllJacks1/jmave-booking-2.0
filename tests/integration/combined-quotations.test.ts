import { hasTestDb } from "./env";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { auditLog, bookingCharges, bookings, clients, loyaltyAccounts, numberSequences, quotations, rateCards, vehicles } from "@/db/schema";
import { getBookingView } from "@/lib/bookings/queries";
import { addPayment, confirmBooking, convertToBooking } from "@/lib/bookings/service";
import { pricingContext } from "@/lib/check-in/service";
import { adjustPoints } from "@/lib/loyalty/service";
import { EXPECTED_RATE_CARD_V1 } from "@/lib/pricing";
import { SD2_FORM, WD1_FORM } from "@/lib/quotes/fixtures";
import type { QuoteFormInput } from "@/lib/quotes/schema";
import { getDocById, issueQuotation, listQuotations, previewPrice, reviseQuotation, saveDraft, saveQuick } from "@/lib/quotes/service";
import { quoteListSchema } from "@/lib/quotes/schema";
import { getProposalById } from "@/lib/quotes/proposal";
import { renderProposalPdf } from "@/lib/pdf/proposal";
import { renderQuotationPdf } from "@/lib/pdf/quotation";
import { ensureDefaultSettings } from "@/lib/settings/service";
import { mkdirSync, writeFileSync } from "node:fs";
import { makeUser, truncateAll } from "./helpers";

type Actor = Awaited<ReturnType<typeof makeUser>>;
function ok<T>(r: { ok: true; data: T } | { ok: false; error: string; status: number }): T {
  if (!r.ok) throw new Error(`${r.status} ${r.error}`);
  return r.data;
}

let sales: Actor;
let admin: Actor;
let client: { id: string };
let cars: { id: string }[];

/** Three With Driver trips: SUV 1 day, SUV 3 days, Sedan 2 days on renter's fuel. */
const wd = (): QuoteFormInput => ({
  ...WD1_FORM,
  clientId: client.id,
  reservationFee: 50000,
  pickupPlace: "Davao Airport",
  destination: "Tagum",
  markupOn: true,
  markupPct: 5,
  withholdingTax: true,
  extraTrips: [
    { ...WD1_FORM, startDate: "2026-12-01", endDate: "2026-12-01", wdDays: 3, mealMode: "auto", destination: "Mati" },
    { ...WD1_FORM, startDate: "2026-12-10", endDate: "2026-12-10", wdDays: 2, bodyType: "sedan", pricingBasis: "renters_fuel", destination: "Digos" },
  ],
});
const sd = (): QuoteFormInput => ({
  ...SD2_FORM,
  clientId: client.id,
  extraTrips: [{ ...SD2_FORM, startDate: "2026-12-01", endDate: "2026-12-04", deposit: 300000 }],
});

async function issue(form: QuoteFormInput) {
  const { id } = ok(await saveDraft(sales, { form }));
  return ok(await issueQuotation(sales, { id, form, overrideReason: "" }));
}
const bookingsOf = (quotationId: string) => db.select().from(bookings).where(eq(bookings.quotationId, quotationId)).orderBy(bookings.tripNo);
const payRf = (bookingId: string) =>
  addPayment(sales, { bookingId, type: "reservation_fee", amountCentavos: 50000, method: "gcash", collectedByUserId: sales.id, paidDate: "2026-11-24", paidTime: "10:00" });

describe.skipIf(!hasTestDb)("combined quotations against the database", { timeout: 30_000 }, () => {
  beforeEach(async () => {
    await truncateAll();
    await ensureDefaultSettings();
    await db.insert(rateCards).values({ version: 1, name: "v1", status: "active", data: EXPECTED_RATE_CARD_V1, source: "test" });
    await db.insert(numberSequences).values([{ key: "QTN-2026", lastValue: 928 }, { key: "QTN-WD2026", lastValue: 118 }]);
    [client] = await db.insert(clients).values({ fullName: "Juan Dela Cruz", companyName: "Sample Trading Inc.", clientType: "corporate" }).returning();
    cars = await db
      .insert(vehicles)
      .values([
        { displayName: "Testcar One", plate: "TST 001", bodyType: "compact" as const },
        { displayName: "Testcar Two", plate: "TST 002", bodyType: "compact" as const },
      ])
      .returning();
    sales = await makeUser("sales");
    admin = await makeUser("admin");
  });
  afterAll(closeDb);

  it("one number and one total; the preview shows every trip and the sum; the list counts trips", async () => {
    const p = ok(await previewPrice(sales, wd()));
    expect(p.trips).toHaveLength(3);
    const { id, number } = await issue(wd());
    expect(number).toBe("QTN-WD2026-119");
    const [row] = await db.select().from(quotations).where(eq(quotations.id, id));
    expect(p.combined?.service === "with_driver" && p.combined.grandTotal).toBe(row.totalCentavos);
    expect(row.extraTrips).toHaveLength(2);
    const { rows } = await listQuotations(quoteListSchema.parse({}));
    expect(rows[0].tripCount).toBe(3);
  });

  it("a trip that does not price: the others still do, no total, and issuing is refused by trip", async () => {
    const form = { ...sd(), extraTrips: [{ ...SD2_FORM, customRateOn: true }] };
    const p = ok(await previewPrice(sales, form));
    expect(p.trips.map((t) => t.error)).toEqual([null, "Enter the custom rental rate."]);
    expect(p.combined).toBeNull();
    const { id } = ok(await saveDraft(sales, { form }));
    expect(await issueQuotation(sales, { id, form, overrideReason: "" })).toMatchObject({ ok: false, status: 400, error: "Trip 2: Enter the custom rental rate." });
    const priced = { ...form, extraTrips: [{ ...SD2_FORM, customRateOn: true, customRate: 100000 }] };
    expect(await issueQuotation(sales, { id, form: priced, overrideReason: "" })).toMatchObject({ ok: false, error: "Trip 2: give a reason for the custom rental rate." });
    const good = { ...priced, extraTrips: [{ ...priced.extraTrips[0], customRateReason: "Contract" }] };
    ok(await issueQuotation(sales, { id, form: good, overrideReason: "" }));
    const [log] = await db.select().from(auditLog).where(eq(auditLog.action, "quotation.issue"));
    expect(log.after).toMatchObject({ trips: 2, customRate: [{ trip: 2, rate: 100000, reason: "Contract" }] });
  });

  it("converting makes one booking per trip, with that trip's dates, type and charges", async () => {
    const { id } = await issue(wd());
    expect(ok(await convertToBooking(sales, { quotationId: id }))).toMatchObject({ number: "QTN-WD2026-119-1", count: 3 });
    const rows = await bookingsOf(id);
    expect(rows.map((b) => [b.number, b.tripNo, b.bodyType, b.destination])).toEqual([
      ["QTN-WD2026-119-1", 1, "suv", "Tagum"],
      ["QTN-WD2026-119-2", 2, "suv", "Mati"],
      ["QTN-WD2026-119-3", 3, "sedan", "Digos"],
    ]);
    const { doc } = (await getDocById(id))!;
    const charges = await db.select().from(bookingCharges);
    expect(charges.reduce((s, c) => s + c.amountCentavos, 0)).toBe(doc.result.service === "with_driver" ? doc.result.amountPayable : 0);
    expect(new Set(charges.map((c) => c.bookingId)).size).toBe(3);
    // Check-in and the VRA price extras by the booking's own trip.
    expect(await pricingContext(db, rows[1])).toMatchObject({ quotedDays: 3, pricingBasis: "all_in" });
    expect(await pricingContext(db, rows[2])).toMatchObject({ quotedDays: 2, pricingBasis: "renters_fuel", bodyType: "sedan" });
    expect(await convertToBooking(sales, { quotationId: id })).toMatchObject({ ok: false, status: 409 });
  });

  it("one reservation fee confirms every trip; the quotation reads Confirmed once all are", async () => {
    const { id } = await issue(sd());
    ok(await convertToBooking(sales, { quotationId: id }));
    const [a, b] = await bookingsOf(id);
    expect(await confirmBooking(sales, { id: b.id, vehicleId: cars[1].id })).toMatchObject({ ok: false });
    ok(await payRf(a.id));
    expect((await getBookingView(b.id))!).toMatchObject({ feeOnSibling: true });
    ok(await confirmBooking(sales, { id: b.id, vehicleId: cars[1].id }));
    ok(await confirmBooking(sales, { id: a.id, vehicleId: cars[0].id }));
    expect((await getBookingView(b.id))!.trips.map((t) => t.status)).toEqual(["confirmed", "confirmed"]);
  });

  it("a fee paid on another quotation does not count", async () => {
    const first = await issue({ ...sd(), extraTrips: [] });
    const other = await issue(sd());
    const paid = ok(await convertToBooking(sales, { quotationId: first.id }));
    ok(await payRf(paid.id));
    const b = ok(await convertToBooking(sales, { quotationId: other.id }));
    expect((await getBookingView(b.id))!.feeOnSibling).toBe(false);
  });

  it("points are redeemed once, on trip 1", async () => {
    const [account] = await db.insert(loyaltyAccounts).values({ cardNo: "JMV-0001", clientId: client.id, memberSince: "2026-11-01", expiresAt: "2027-11-01" }).returning();
    ok(await adjustPoints(admin, { accountId: account.id, points: 10_000, reason: "Test points" }));
    const { id } = await issue({ ...sd(), rewardsMode: "discount", rewardsPoints: 5000 });
    ok(await convertToBooking(sales, { quotationId: id }));
    const [a, b] = await bookingsOf(id);
    ok(await payRf(a.id));
    expect(ok(await confirmBooking(sales, { id: b.id, vehicleId: cars[1].id })).pointsRedeemed).toBe(0);
    expect(ok(await confirmBooking(sales, { id: a.id, vehicleId: cars[0].id })).pointsRedeemed).toBe(5000);
  });

  it("revising keeps the trips; quick estimates have one trip", async () => {
    const { id } = await issue(sd());
    const rev = ok(await reviseQuotation(sales, { id }));
    const [row] = await db.select().from(quotations).where(eq(quotations.id, rev.id));
    expect((row.inputs as { extraTrips: unknown[] }).extraTrips).toHaveLength(1);
    const quick = ok(await saveQuick(sales, { form: { ...sd(), clientId: null } }));
    const [q] = await db.select().from(quotations).where(eq(quotations.id, quick.id));
    expect(q.extraTrips).toBeNull();
  });

  it("client copy and formal letter render for both services", async () => {
    for (const [name, form] of [["wd", wd()], ["sd", sd()]] as const) {
      const { id } = await issue(form);
      const { doc } = (await getDocById(id))!;
      const files = { [`${name}-combined.pdf`]: await renderQuotationPdf(doc), [`${name}-combined-formal.pdf`]: await renderProposalPdf((await getProposalById(id))!) };
      for (const [file, buf] of Object.entries(files)) {
        expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
        // PDF_OUT=<dir> keeps the files for a visual check.
        if (process.env.PDF_OUT) {
          mkdirSync(process.env.PDF_OUT, { recursive: true });
          writeFileSync(`${process.env.PDF_OUT}/${file}`, buf);
        }
      }
    }
  });
});
