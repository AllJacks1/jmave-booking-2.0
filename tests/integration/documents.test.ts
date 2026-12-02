/**
 * 2026-12-01 documents work: draft PDFs, the formal quotation letter, and
 * the Vehicle Rental Agreement (generate, readings, email) against the
 * database. Invented data only.
 */
import { hasTestDb } from "./env";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { auditLog, bookings, clients, numberSequences, outbox, rateCards, vehicles } from "@/db/schema";
import { addPayment, confirmBooking, convertToBooking } from "@/lib/bookings/service";
import { recordRelease, recordReturn } from "@/lib/check-in/service";
import { nextVraNumber, vraSequenceKey } from "@/lib/numbering";
import { renderProposalPdf } from "@/lib/pdf/proposal";
import { renderQuotationPdf } from "@/lib/pdf/quotation";
import { renderVraPdf } from "@/lib/pdf/vra";
import { EXPECTED_RATE_CARD_V1 } from "@/lib/pricing";
import { SD2_FORM } from "@/lib/quotes/fixtures";
import { getProposalById } from "@/lib/quotes/proposal";
import type { QuoteFormInput } from "@/lib/quotes/schema";
import { getDocById, issueQuotation, saveDraft } from "@/lib/quotes/service";
import { ensureDefaultSettings } from "@/lib/settings/service";
import { generateVra, getVraDoc, sendVraEmail } from "@/lib/vra/service";
import { makeUser, truncateAll } from "./helpers";

type Actor = Awaited<ReturnType<typeof makeUser>>;
type Result<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

function ok<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`${r.status} ${r.error}`);
  return r.data;
}
function fail<T>(r: Result<T>) {
  if (r.ok) throw new Error("expected failure");
  return r;
}
const isPdf = (b: Buffer) => b.subarray(0, 5).toString() === "%PDF-";

let sales: Actor;
let ops: Actor;
let car: { id: string };
let client: { id: string };

const START = { date: "2026-11-10", time: "09:00" };
const END = { date: "2026-11-11", time: "09:00" };

async function seed() {
  await ensureDefaultSettings();
  await db.insert(rateCards).values({ version: 1, name: "v1", status: "active", data: EXPECTED_RATE_CARD_V1, source: "test" });
  [car] = await db
    .insert(vehicles)
    .values({ displayName: "Vios Silver AT TST 5151", plate: "TST 5151", bodyType: "sedan", fuelType: "gasoline", tankCapacityL: 42 })
    .returning();
  [client] = await db
    .insert(clients)
    .values({ fullName: "Dina Docs", companyName: "Example Trading Corp.", clientType: "corporate", email: "dina@example.com", phone: "+639170001111", address: "Lanang, Davao City" })
    .returning();
  sales = await makeUser("sales");
  ops = await makeUser("operations");
}

function form(over: Partial<QuoteFormInput> = {}): QuoteFormInput {
  return {
    ...SD2_FORM,
    bodyType: "sedan",
    category: "primo",
    deliveryFee: 0,
    clientId: client.id,
    vehicleId: car.id,
    startDate: START.date,
    startTime: START.time,
    endDate: END.date,
    endTime: END.time,
    contactDesignation: "Purchasing Officer",
    ...over,
  };
}

async function booking() {
  const f = form();
  const { id } = ok(await saveDraft(sales, { form: f }));
  const q = ok(await issueQuotation(sales, { id, form: f, overrideReason: "" }));
  return ok(await convertToBooking(sales, { quotationId: q.id }));
}

describe.skipIf(!hasTestDb)("Documents: drafts, formal quotation, VRA", () => {
  beforeEach(async () => {
    await truncateAll();
    await seed();
  });
  afterAll(closeDb);

  it("a priced draft prints (client copy and formal letter), marked as a draft", async () => {
    const { id } = ok(await saveDraft(sales, { form: form() }));
    const found = await getDocById(id);
    expect(found?.doc.status).toBe("draft");
    expect(found?.doc.number).toBeNull();
    expect(isPdf(await renderQuotationPdf(found!.doc))).toBe(true);

    const p = await getProposalById(id);
    expect(p?.to).toMatchObject({ company: "Example Trading Corp.", contactName: "Dina Docs", designation: "Purchasing Officer", email: "dina@example.com" });
    expect(isPdf(await renderProposalPdf(p!))).toBe(true);
  });

  it("client copy says Confirmed once the booking is confirmed", async () => {
    const b = await booking();
    const quotationId = (await db.select({ q: bookings.quotationId }).from(bookings).where(eq(bookings.id, b.id)))[0].q!;
    expect((await getDocById(quotationId))?.doc.reservationConfirmed).toBe(false);
    ok(await addPayment(sales, { bookingId: b.id, type: "reservation_fee", amountCentavos: 50_000, method: "gcash", collectedByUserId: sales.id, paidDate: "2026-11-05", paidTime: "10:00" }));
    ok(await confirmBooking(sales, { id: b.id }));
    expect((await getDocById(quotationId))?.doc.reservationConfirmed).toBe(true);
  });

  it("VRA: refused before confirmation, then one number per booking, audited", async () => {
    const b = await booking();
    expect(fail(await generateVra(ops, { bookingId: b.id }))).toMatchObject({ status: 409 });

    ok(await addPayment(sales, { bookingId: b.id, type: "reservation_fee", amountCentavos: 50_000, method: "gcash", collectedByUserId: sales.id, paidDate: "2026-11-05", paidTime: "10:00" }));
    ok(await confirmBooking(sales, { id: b.id }));
    const key = vraSequenceKey(new Date());
    await db.insert(numberSequences).values({ key, lastValue: 591 });

    const first = ok(await generateVra(ops, { bookingId: b.id }));
    expect(first).toEqual({ number: `${key}592`, created: true });
    const again = ok(await generateVra(sales, { bookingId: b.id }));
    expect(again).toEqual({ number: `${key}592`, created: false });

    const audits = await db.select().from(auditLog).where(and(eq(auditLog.entity, "booking"), eq(auditLog.action, "booking.vra_generate")));
    expect(audits).toHaveLength(1);
  });

  it("VRA shows release and return readings, mileage and collections, and emails through the outbox", async () => {
    const b = await booking();
    ok(await addPayment(sales, { bookingId: b.id, type: "reservation_fee", amountCentavos: 50_000, method: "gcash", collectedByUserId: sales.id, paidDate: "2026-11-05", paidTime: "10:00" }));
    ok(await confirmBooking(sales, { id: b.id }));
    ok(await generateVra(ops, { bookingId: b.id }));

    ok(await recordRelease(ops, { bookingId: b.id, actualDate: START.date, actualTime: "09:05", odometerKm: 10_000, fuelLevelEighths: 8 }));
    ok(await recordReturn(ops, { bookingId: b.id, actualDate: END.date, actualTime: "09:30", odometerKm: 10_200, fuelLevelEighths: 8 }));

    const doc = await getVraDoc(b.id);
    expect(doc).not.toBeNull();
    expect(doc!.release.odometerKm).toBe(10_000);
    expect(doc!.return.odometerKm).toBe(10_200);
    expect(doc!.mileage).toMatchObject({ allowanceKm: 150, actualKm: 200, excessKm: 50 });
    expect(doc!.additional.find((r) => r.label === "Excess Mileage")?.amount).toBeGreaterThan(0);
    expect(doc!.additional.find((r) => r.label === "Excess Mileage")?.qty).toBe("50");
    expect(doc!.collections.reservation.gcash).toBe(50_000);
    expect(doc!.client.company).toBe("Example Trading Corp.");
    expect(isPdf(await renderVraPdf(doc!))).toBe(true);

    const sent = ok(await sendVraEmail(ops, { bookingId: b.id, to: "dina@example.com", message: "" }));
    const [row] = await db.select().from(outbox).where(eq(outbox.id, sent.outboxId));
    expect(row).toMatchObject({ kind: "email", entity: "booking", entityId: b.id, status: "pending" });
    expect((row.payload as { attachments: unknown[] }).attachments).toEqual([{ kind: "vra_pdf", bookingId: b.id, filename: `${doc!.number}_${doc!.booking.number}.pdf` }]);
  });

  it("emailing a VRA that was never generated is refused", async () => {
    const b = await booking();
    expect(fail(await sendVraEmail(sales, { bookingId: b.id, to: "dina@example.com", message: "" }))).toMatchObject({ status: 409 });
  });

  it("VRA numbers never repeat across bookings", async () => {
    const at = new Date();
    const [a, c] = await db.transaction(async (tx) => [await nextVraNumber(tx, at), await nextVraNumber(tx, at)]);
    expect(a).not.toBe(c);
  });
});
