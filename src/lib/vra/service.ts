/**
 * Vehicle Rental Agreement (VRA): generate (allocates the VRA number once),
 * load the document, and email it through the outbox (PLAN §6.6). The PDF
 * is rendered on request from the booking as it is now, so a VRA printed
 * after the return shows the in-readings and return charges.
 */
import "server-only";
import { asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "@/db/client";
import { bookingCharges, bookings, clients, drivers, payments, quotations, user, vehicles } from "@/db/schema";
import { ActionError, defineAction } from "@/lib/actions";
import { withAudit } from "@/lib/audit";
import { SOURCE_CHANNEL_LABELS, type BookingStatus } from "@/lib/bookings/constants";
import { lockBooking } from "@/lib/bookings/service";
import { bookingMovements, pricingContext } from "@/lib/check-in/service";
import type { EmailPayload } from "@/lib/email/types";
import { vraEmailContent } from "@/lib/email/vra-email";
import { nextVraNumber } from "@/lib/numbering";
import { enqueueOutbox } from "@/lib/outbox/enqueue";
import { billedDays, hourlyRateFor } from "@/lib/pricing/check-in";
import { hourTiersOf } from "@/lib/pricing/hour-tiers";
import { bodyTypeLabel, BUILT_IN_CATALOG, vehicleCatalog, type VehicleCatalog } from "@/lib/pricing/catalog";
import { entityDeliveries } from "@/lib/quotes/email";
import type { StoredTrip } from "@/lib/quotes/trips";
import { getSettings } from "@/lib/settings/service";
import { buildVraDoc, vraFileName, type VraDoc, type VraReading } from "./document";

/** A VRA exists from confirmation on (the car is held for the client). */
export const VRA_STATUSES: readonly BookingStatus[] = ["confirmed", "released", "returned", "closed"];

export function vraAllowed(status: BookingStatus): boolean {
  return VRA_STATUSES.includes(status);
}

const bookingIdSchema = z.object({ bookingId: z.uuid() });

/** Allocate the VRA number (first time only) and record who generated it. */
export const generateVra = defineAction({
  permission: "bookings.vra",
  input: bookingIdSchema,
  handler: async (actor, { bookingId }) => {
    return db.transaction(async (tx) => {
      const cur = await lockBooking(tx, bookingId);
      if (cur.vraNumber) return { number: cur.vraNumber, created: false };
      if (!vraAllowed(cur.status)) throw new ActionError(409, "Confirm the booking before generating its VRA.");
      const now = new Date();
      const number = await nextVraNumber(tx, now);
      await tx.update(bookings).set({ vraNumber: number, vraIssuedAt: now, vraIssuedBy: actor.id, updatedAt: now }).where(eq(bookings.id, cur.id));
      await withAudit(actor, "booking.vra_generate", "booking", cur.id, { vraNumber: null }, { vraNumber: number }, tx);
      return { number, created: true };
    });
  },
});

function reading(e: Awaited<ReturnType<typeof bookingMovements>>[number] | undefined): VraReading {
  return e
    ? { at: e.actualAt, odometerKm: e.odometerKm, fuelEighths: e.fuelLevelEighths, inspector: e.recordedByName, delivery: e.delivery, notes: e.notes }
    : { at: null, odometerKm: null, fuelEighths: null, inspector: null, delivery: false, notes: null };
}

/** Refundable deposit on the stored quotation result (Self-Drive only). */
function quotedDeposit(result: unknown): number | null {
  const deposit = (result as { payable?: { deposit?: unknown } } | null)?.payable?.deposit;
  return typeof deposit === "number" && Number.isInteger(deposit) && deposit > 0 ? deposit : null;
}

/** The VRA document of a booking; null when the booking has no VRA yet. */
export async function getVraDoc(bookingId: string): Promise<VraDoc | null> {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b || !b.vraNumber || !b.vraIssuedAt) return null;
  const issuer = alias(user, "issuer");
  const [client, vehicle, driver, charges, pays, movements, settings, issuedBy, quoteResult] = await Promise.all([
    b.clientId ? db.select().from(clients).where(eq(clients.id, b.clientId)).then((r) => r[0] ?? null) : null,
    b.vehicleId
      ? db
          .select({ displayName: vehicles.displayName, plate: vehicles.plate, bodyType: vehicles.bodyType })
          .from(vehicles)
          .where(eq(vehicles.id, b.vehicleId))
          .then((r) => r[0] ?? null)
      : null,
    b.driverId ? db.select({ name: drivers.name, phone: drivers.phone }).from(drivers).where(eq(drivers.id, b.driverId)).then((r) => r[0] ?? null) : null,
    db.select().from(bookingCharges).where(eq(bookingCharges.bookingId, b.id)).orderBy(asc(bookingCharges.sortOrder), asc(bookingCharges.createdAt)),
    db.select().from(payments).where(eq(payments.bookingId, b.id)).orderBy(asc(payments.paidAt), asc(payments.createdAt)),
    bookingMovements(b.id),
    getSettings(),
    b.vraIssuedBy ? db.select({ name: issuer.displayName }).from(issuer).where(eq(issuer.id, b.vraIssuedBy)).then((r) => r[0]?.name ?? null) : null,
    b.quotationId ? db.select({ result: quotations.result, extraTrips: quotations.extraTrips }).from(quotations).where(eq(quotations.id, b.quotationId)).then(([q]) => (b.tripNo > 1 ? (q?.extraTrips as StoredTrip[] | null)?.[b.tripNo - 2]?.result : q?.result) ?? null) : null,
  ]);

  // Mileage allowance and billed days, as the return check-in counts them.
  let allowance: number | null = null;
  let days = billedDays(b.service, b.startAt, b.endAt, null);
  const rates: { perKm: number | null; perHour: number | null } = { perKm: null, perHour: null };
  let catalog: VehicleCatalog | null = null;
  try {
    const ctx = await pricingContext(db, b);
    catalog = vehicleCatalog(ctx.card);
    allowance = ctx.card.mileageAllowanceKmPerDay;
    days = billedDays(b.service, b.startAt, b.endAt, ctx.quotedDays, hourTiersOf(ctx.card, "selfDrive"));
    rates.perKm = ctx.card.vehicleClasses[ctx.bodyType].excessPerKm;
    rates.perHour = hourlyRateFor(ctx.card, b.service, ctx.bodyType, ctx.pricingBasis);
  } catch {
    // No body type or rate card (imported history): print without the allowance.
  }

  const release = movements.find((m) => m.kind === "release");
  const ret = movements.find((m) => m.kind === "return");
  return buildVraDoc({
    number: b.vraNumber,
    issuedAt: b.vraIssuedAt,
    issuedByName: issuedBy,
    business: settings.business,
    booking: {
      number: b.number,
      service: b.service,
      startAt: b.startAt,
      endAt: b.endAt,
      destination: b.destination,
      deliveryAddress: b.deliveryAddress,
      pickupAddress: b.pickupAddress,
      sourceLabel: b.sourceChannel ? SOURCE_CHANNEL_LABELS[b.sourceChannel] : client?.source === "website" ? "Website" : null,
      itinerary: b.itinerary,
      driverName: driver?.name ?? null,
      driverPhone: driver?.phone ?? null,
      driverNameOnLicense: b.driverNameOnLicense,
      driversLicenseNo: b.driversLicenseNo ?? client?.driversLicenseNo ?? null,
      idsPresented: b.idsPresented,
    },
    client: {
      name: client?.fullName ?? b.clientName,
      fbName: client?.fbName ?? null,
      phone: client?.phone ?? null,
      email: client?.email ?? null,
      birthday: client?.birthday ?? null,
      address: client?.address ?? null,
      altName: client?.altContactName ?? null,
      altPhone: client?.altContactPhone ?? null,
      type: client?.clientType ?? "individual",
      company: client?.companyName ?? null,
    },
    vehicle: {
      name: vehicle?.displayName ?? b.vehicleLabel,
      plate: vehicle?.plate ?? null,
      bodyLabel: vehicle?.bodyType ? bodyTypeLabel(catalog ?? BUILT_IN_CATALOG, vehicle.bodyType) : null,
    },
    release: reading(release),
    return: reading(ret),
    extensions: movements.filter((m) => m.kind === "extension").map((m) => ({ from: m.previousEndAt, to: m.newEndAt, at: m.actualAt })),
    allowanceKmPerDay: allowance,
    billedDays: days,
    rates,
    depositRequired: quotedDeposit(quoteResult),
    charges: charges.map((c) => ({ kind: c.kind, code: c.code, label: c.label, amount: c.amountCentavos, source: c.source, createdAt: c.createdAt })),
    payments: pays.map((p) => ({ type: p.type, direction: p.direction, method: p.method, amount: p.amountCentavos, paidAt: p.paidAt, voided: p.voidedAt !== null })),
  });
}

export const sendVraEmailSchema = z.object({
  bookingId: z.uuid(),
  to: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
  message: z.string().trim().max(4000, "At most 4,000 characters").default(""),
});
export type SendVraEmailInput = z.input<typeof sendVraEmailSchema>;

/** Queue the VRA by email (the worker renders and attaches the PDF). */
export const sendVraEmail = defineAction({
  permission: "bookings.vra",
  input: sendVraEmailSchema,
  handler: async (actor, { bookingId, to, message }) => {
    const doc = await getVraDoc(bookingId);
    if (!doc) throw new ActionError(409, "Generate the VRA before sending it.");
    const content = vraEmailContent(doc, { message, senderName: actor.displayName });
    const replyTo = doc.business.email?.trim() || null;
    const payload: EmailPayload = {
      to: [to],
      replyTo: replyTo && z.email().safeParse(replyTo).success ? replyTo : null,
      subject: content.subject,
      text: content.text,
      html: content.html,
      attachments: [{ kind: "vra_pdf", bookingId, filename: vraFileName(doc) }],
    };
    return db.transaction(async (tx) => {
      const item = await enqueueOutbox(tx, { kind: "email", payload, entity: "booking", entityId: bookingId, createdBy: actor.id });
      await withAudit(actor, "booking.vra_email", "booking", bookingId, null, { outboxId: item.id, to, vraNumber: doc.number }, tx);
      return { outboxId: item.id };
    });
  },
});

/** VRA emails of a booking, newest first. */
export async function vraDeliveries(bookingId: string) {
  return entityDeliveries("booking", bookingId);
}
