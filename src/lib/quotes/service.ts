import "server-only";
import { and, asc, desc, eq, gte, ilike, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { db, type DbOrTx } from "@/db/client";
import { bookings, clients, inquiries, loyaltyAccounts, quotations, rateCards, user, vehicles, type QuotationRow } from "@/db/schema";
import { ActionError, defineAction } from "@/lib/actions";
import { withAudit } from "@/lib/audit";
import { newShareToken } from "./share-token";
import { can } from "@/lib/permissions";
import type { CurrentUser } from "@/lib/auth/session";
import { nextQuotationNumber } from "@/lib/numbering";
import { BUILT_IN_CATALOG, categoryLabel, combineResults, PricingInputError, rateCardDataSchema, vehicleCatalog, type BodyType, type Category, type RateCardData, type VehicleCatalog } from "@/lib/pricing";
import { searchClients } from "@/lib/clients/service";
import { checkTypeAvailability, type TypeAvailability } from "@/lib/bookings/type-availability";
import { catalogOfCard, holidayDates } from "@/lib/rates/service";
import { getSettings } from "@/lib/settings/service";
import { terminalFeeBpsOf } from "@/lib/settings/schema";
import { maybeSendStaffIntake } from "@/lib/rework/leads";
import { balanceOf, checkRedeemable, isExpired } from "@/lib/loyalty/ledger";
import { addDaysToKey, manilaDateKey, manilaToUtc, startOfManilaDay } from "@/lib/time";
import {
  bodyLabel,
  clientResult,
  effectiveStatus,
  vehicleLabel,
  type Business,
  type DocTrip,
  type EffectiveStatus,
  type QuoteDoc,
  type QuoteSnapshot,
} from "./document";
import { priceTrips, redemptionOf, type PricedQuote, type QuoteResult } from "./engine";
import { storedTrips, tripForms, type StoredTrip } from "./trips";
import {
  issueSchema,
  markLostSchema,
  quoteFormSchema,
  quoteIdSchema,
  saveDraftSchema,
  saveQuickSchema,
  type ClientHit,
  type QuoteForm,
  type QuoteListQuery,
  type TripForm,
  upgradeStoredForm,
} from "./schema";

export const QUOTES_PAGE_SIZE = 50;

// ---------------------------------------------------------------------------
// Pricing context
// ---------------------------------------------------------------------------

type ClientCtx = { id: string; fullName: string; fbName: string | null; isBlacklisted: boolean; blacklistReason: string | null; firstRentalAt: Date | null; clientType: "individual" | "corporate" };
type VehicleCtx = { id: string; displayName: string; bodyType: BodyType | null; fuelType: "gasoline" | "premium" | "diesel" | null };

async function activeCard(executor: DbOrTx): Promise<{ id: string; data: RateCardData }> {
  const [row] = await executor.select({ id: rateCards.id, data: rateCards.data }).from(rateCards).where(eq(rateCards.status, "active"));
  if (!row) throw new ActionError(409, "There is no active rate card. Ask a Super Admin to import or activate one.");
  const parsed = rateCardDataSchema.safeParse(row.data);
  if (!parsed.success) throw new ActionError(500, "The active rate card has invalid values.");
  return { id: row.id, data: parsed.data };
}

async function loadClient(executor: DbOrTx, id: string | null): Promise<ClientCtx | null> {
  if (!id) return null;
  const [c] = await executor
    .select({
      id: clients.id,
      fullName: clients.fullName,
      fbName: clients.fbName,
      isBlacklisted: clients.isBlacklisted,
      blacklistReason: clients.blacklistReason,
      firstRentalAt: clients.firstRentalAt,
      clientType: clients.clientType,
    })
    .from(clients)
    .where(eq(clients.id, id));
  if (!c) throw new ActionError(404, "Client not found.", { clientId: ["Client not found"] });
  return c;
}

async function loadVehicle(executor: DbOrTx, id: string | null): Promise<VehicleCtx | null> {
  if (!id) return null;
  const [v] = await executor
    .select({ id: vehicles.id, displayName: vehicles.displayName, bodyType: vehicles.bodyType, fuelType: vehicles.fuelType })
    .from(vehicles)
    .where(eq(vehicles.id, id));
  if (!v) throw new ActionError(404, "Vehicle not found.", { vehicleId: ["Vehicle not found"] });
  return v;
}

type Loaded = { card: { id: string; data: RateCardData }; client: ClientCtx | null; vehicle: VehicleCtx | null; holidays: string[]; terminalFeeBps: number };

async function loadContext(executor: DbOrTx, form: QuoteForm): Promise<Loaded> {
  const [card, client, vehicle, holidays, settings] = await Promise.all([
    activeCard(executor),
    loadClient(executor, form.clientId),
    loadVehicle(executor, form.vehicleId),
    holidayDates(),
    getSettings(executor),
  ]);
  return { card, client, vehicle, holidays, terminalFeeBps: terminalFeeBpsOf(settings) };
}

/** Trip 1 with the total of all trips, and the other trips of a combined quotation. */
type Priced = PricedQuote & { extra: PricedQuote[] };

function price(form: QuoteForm, l: Loaded): Priced {
  const [first, ...extra] = priceTrips(tripForms(form), { card: l.card.data, holidays: l.holidays, client: l.client, vehicle: l.vehicle, terminalFeeBps: l.terminalFeeBps });
  return { ...first, total: [first, ...extra].reduce((s, t) => s + t.total, 0), extra };
}

/** Price or return the engine's message (bad input is not a server error). */
function tryPrice(form: QuoteForm, l: Loaded): { priced: Priced | null; error: string | null } {
  try {
    return { priced: price(form, l), error: null };
  } catch (e) {
    if (e instanceof PricingInputError) return { priced: null, error: e.message };
    if (e instanceof Error && /^(Trip \d+: )?Invalid (date|time)/.test(e.message)) return { priced: null, error: e.message };
    throw e;
  }
}

function snapshotOf(form: QuoteForm, l: Loaded, consultantName: string | null): QuoteSnapshot {
  return {
    clientName: l.client?.fullName ?? (form.clientName || null),
    clientFbName: l.client?.fbName ?? null,
    vehicleName: l.vehicle?.displayName ?? null,
    consultantName,
  };
}

/** Columns derived from a priced (or unpriced) form. */
function derivedColumns(form: QuoteForm, l: Loaded, priced: Priced | null) {
  const extraTrips = (priced?.extra ?? []).map(
    (t): StoredTrip => ({ result: t.result, startAt: t.startAt.toISOString(), endAt: t.endAt.toISOString(), bodyType: t.bodyType, category: t.category }),
  );
  return {
    service: form.service,
    clientId: form.clientId,
    clientName: l.client?.fullName ?? (form.clientName || null),
    vehicleId: form.vehicleId,
    bodyType: priced?.bodyType ?? l.vehicle?.bodyType ?? form.bodyType,
    category: priced ? priced.category : form.category,
    startAt: priced?.startAt ?? null,
    endAt: priced?.endAt ?? null,
    inputs: form,
    result: priced?.result ?? null,
    extraTrips: extraTrips.length ? extraTrips : null,
    rateCardId: priced ? l.card.id : null,
    totalCentavos: priced?.total ?? null,
  };
}

// ---------------------------------------------------------------------------
// Live price (quick + formal forms)
// ---------------------------------------------------------------------------

export type PricePreview = {
  error: string | null;
  result: QuoteResult | null;
  startAt: string | null;
  endAt: string | null;
  schedule: PricedQuote["schedule"];
  clientIsRepeat: boolean | null;
  vehicleLabel: string | null;
  client: { id: string; fullName: string; isBlacklisted: boolean; blacklistReason: string | null; isRepeat: boolean; clientType: string } | null;
  /** How many cars of the priced type + category are free for the priced window. */
  availability: TypeAvailability | null;
  /** The client's loyalty card (for redemption), and why the redemption cannot be issued. */
  loyalty: LoyaltySummary | null;
  rewardsProblem: string | null;
  /** Every trip priced on its own (one entry on an ordinary quotation). */
  trips: TripPreview[];
  /** Totals of all trips; null unless there are several and all price. */
  combined: QuoteResult | null;
};

export type TripPreview = Pick<PricePreview, "error" | "result" | "startAt" | "endAt" | "schedule" | "vehicleLabel" | "availability">;

export type LoyaltySummary = { cardNo: string; balance: number; expiresAt: string; expired: boolean };

async function loyaltySummary(executor: DbOrTx, clientId: string | null): Promise<LoyaltySummary | null> {
  if (!clientId) return null;
  const [a] = await executor.select().from(loyaltyAccounts).where(eq(loyaltyAccounts.clientId, clientId));
  if (!a) return null;
  return { cardNo: a.cardNo, balance: await balanceOf(executor, a.id), expiresAt: a.expiresAt, expired: isExpired(a, manilaDateKey(new Date())) };
}

export const previewPrice = defineAction({
  permission: "quotes.manage",
  input: quoteFormSchema,
  handler: async (_actor, form): Promise<PricePreview> => {
    const l = await loadContext(db, form);
    const catalog = vehicleCatalog(l.card.data);
    // Trips price one by one, so a mistake in one still shows the others.
    const trips = await Promise.all(
      tripForms(form).map(async (f, i): Promise<TripPreview & { priced: PricedQuote | null }> => {
        const vehicle = i === 0 ? l.vehicle : null;
        const { priced, error } = tryPrice({ ...f, extraTrips: [] }, { ...l, vehicle });
        const { bodyType, category } = priced ?? { bodyType: vehicle?.bodyType ?? f.bodyType, category: f.category };
        return {
          priced,
          error,
          result: priced?.result ?? null,
          startAt: priced?.startAt.toISOString() ?? null,
          endAt: priced?.endAt.toISOString() ?? null,
          schedule: priced?.schedule ?? null,
          vehicleLabel: vehicleLabel(vehicle?.displayName ?? null, bodyType, category, catalog),
          availability: priced ? await checkTypeAvailability(db, { bodyType: priced.bodyType, category: priced.category }, priced, catalog) : null,
        };
      }),
    );
    const { priced, ...first } = trips[0];
    const results = trips.flatMap((t) => (t.result ? [t.result] : []));
    const [loyalty, rewardsProblem] = await Promise.all([
      loyaltySummary(db, form.clientId),
      priced ? checkRedeemable(db, form.clientId, redemptionOf(priced.result)) : Promise.resolve(null),
    ]);
    return {
      ...first,
      loyalty,
      rewardsProblem,
      clientIsRepeat: priced?.clientIsRepeat ?? null,
      trips: trips.map((t) => ({ error: t.error, result: t.result, startAt: t.startAt, endAt: t.endAt, schedule: t.schedule, vehicleLabel: t.vehicleLabel, availability: t.availability })),
      combined: trips.length > 1 && results.length === trips.length ? combineResults(results) : null,
      client: l.client
        ? {
            id: l.client.id,
            fullName: l.client.fullName,
            isBlacklisted: l.client.isBlacklisted,
            blacklistReason: l.client.blacklistReason,
            isRepeat: l.client.firstRentalAt !== null,
            clientType: l.client.clientType,
          }
        : null,
    };
  },
});

// ---------------------------------------------------------------------------
// Quick quotation: saved as an issued estimate without a number
// ---------------------------------------------------------------------------

async function validityHours(executor: DbOrTx) {
  return (await getSettings(executor)).quote_validity_hours;
}

/** Estimates have one trip and never redeem points (only formal quotations do, Phase 3 brief §6). */
function withoutRewards(form: QuoteForm): QuoteForm {
  return { ...form, rewardsMode: "none", rewardsPoints: 0, rewardsHours: 0, extraTrips: [] };
}

const onCustomRate = (form: TripForm) => form.service === "self_drive" && form.customRateOn;

export const saveQuick = defineAction({
  permission: "quotes.manage",
  input: saveQuickSchema,
  handler: async (actor, { id, form: raw }) => {
    const form = withoutRewards(raw);
    if (onCustomRate(form)) throw new ActionError(400, "Custom rates are for formal quotations.", { customRateOn: ["Use a formal quotation"] });
    return db.transaction(async (tx) => {
      const l = await loadContext(tx, form);
      const { priced, error } = tryPrice(form, l);
      if (!priced) throw new ActionError(400, error ?? "This quotation does not price.");
      const now = new Date();
      const validUntil = new Date(now.getTime() + (await validityHours(tx)) * 3_600_000);
      const values = {
        ...derivedColumns(form, l, priced),
        kind: "quick" as const,
        status: "issued" as const,
        issuedAt: now,
        validUntil,
        snapshot: snapshotOf(form, l, actor.displayName),
      };
      if (id) {
        const [cur] = await tx.select().from(quotations).where(eq(quotations.id, id)).for("update");
        if (!cur) throw new ActionError(404, "Quotation not found.");
        if (cur.kind !== "quick") throw new ActionError(409, "Only quick quotations can be saved here.");
        await tx.update(quotations).set(values).where(eq(quotations.id, id));
        return { id, validUntil: validUntil.toISOString() };
      }
      const [row] = await tx
        .insert(quotations)
        .values({ ...values, consultantId: actor.id, createdBy: actor.id })
        .returning({ id: quotations.id });
      await withAudit(actor, "quotation.quick_save", "quotation", row.id, null, { total: priced.total, service: form.service }, tx);
      return { id: row.id, validUntil: validUntil.toISOString() };
    });
  },
});

// ---------------------------------------------------------------------------
// Formal quotation: draft (autosave), issue, revise, lost, accepted
// ---------------------------------------------------------------------------

export const saveDraft = defineAction({
  permission: "quotes.manage",
  input: saveDraftSchema,
  handler: async (actor, { id, form }) => {
    return db.transaction(async (tx) => {
      const l = await loadContext(tx, form);
      const { priced, error } = tryPrice(form, l);
      const values = { ...derivedColumns(form, l, priced), snapshot: snapshotOf(form, l, null) };
      if (id) {
        const [cur] = await tx.select({ status: quotations.status, kind: quotations.kind }).from(quotations).where(eq(quotations.id, id)).for("update");
        if (!cur) throw new ActionError(404, "Quotation not found.");
        if (cur.kind !== "formal" || cur.status !== "draft") throw new ActionError(409, "Issued quotations are read-only. Revise it instead.");
        await tx.update(quotations).set(values).where(eq(quotations.id, id));
        return { id, error, savedAt: new Date().toISOString() };
      }
      const [row] = await tx
        .insert(quotations)
        .values({ ...values, kind: "formal", status: "draft", consultantId: actor.id, createdBy: actor.id })
        .returning({ id: quotations.id });
      return { id: row.id, error, savedAt: new Date().toISOString() };
    });
  },
});

function shareToken() {
  return newShareToken();
}

export const issueQuotation = defineAction({
  permission: "quotes.manage",
  input: issueSchema,
  handler: async (actor, { id, form, overrideReason }) => {
    return db.transaction(async (tx) => {
      const [cur] = await tx.select().from(quotations).where(eq(quotations.id, id)).for("update");
      if (!cur) throw new ActionError(404, "Quotation not found.");
      if (cur.kind !== "formal" || cur.status !== "draft") throw new ActionError(409, "This quotation is already issued.");
      if (!form.clientId) throw new ActionError(400, "Choose or add a client before issuing.", { clientId: ["Choose a client"] });

      const l = await loadContext(tx, form);
      let override: { reason: string; by: string } | null = null;
      if (l.client?.isBlacklisted) {
        if (!can(actor, "quotes.override_blacklist")) {
          throw new ActionError(403, "This client is blacklisted. Only an Admin can issue a quotation for them.");
        }
        if (!overrideReason) {
          throw new ActionError(400, "Give a reason to issue for a blacklisted client.", { overrideReason: ["Give a reason"] });
        }
        override = { reason: overrideReason, by: actor.id };
      }
      const { priced, error } = tryPrice(form, l);
      if (!priced) throw new ActionError(400, error ?? "This quotation does not price.");

      const forms = tripForms(form);
      const noReason = forms.findIndex((f) => onCustomRate(f) && !f.customRateReason);
      if (noReason >= 0) {
        const where = forms.length > 1 ? `Trip ${noReason + 1}: give` : "Give";
        throw new ActionError(400, `${where} a reason for the custom rental rate.`, { [noReason ? `extraTrips.${noReason - 1}.customRateReason` : "customRateReason"]: ["Give a reason"] });
      }
      const customRates = [priced, ...priced.extra].flatMap(({ result }, i) => {
        const f = forms[i];
        return onCustomRate(f) && result.service === "self_drive"
          ? [{ ...(forms.length > 1 ? { trip: i + 1 } : {}), rate: f.customRate, per: f.customRatePer, standardRental: result.standardRental, reason: f.customRateReason }]
          : [];
      });
      // One trip keeps the plain object of earlier audit entries.
      const customRate = forms.length > 1 ? customRates : customRates[0];

      // Rewards (Sales+): card must exist, not be expired, and cover the points.
      const redemption = redemptionOf(priced.result);
      if (redemption) {
        if (!can(actor, "rewards.redeem")) throw new ActionError(403, "You cannot redeem rewards.");
        const problem = await checkRedeemable(tx, form.clientId, redemption);
        if (problem) throw new ActionError(409, problem, { rewardsMode: [problem] });
      }

      const now = new Date();
      const validUntil = new Date(now.getTime() + (await validityHours(tx)) * 3_600_000);
      const number = await nextQuotationNumber(tx, form.service, now);
      const [consultant] = await tx
        .select({ displayName: user.displayName })
        .from(user)
        .where(eq(user.id, cur.consultantId ?? actor.id));
      const values = {
        ...derivedColumns(form, l, priced),
        // Drafts from the public booking page have no consultant until someone issues them.
        consultantId: cur.consultantId ?? actor.id,
        number,
        status: "issued" as const,
        issuedAt: now,
        validUntil,
        shareToken: shareToken(),
        snapshot: snapshotOf(form, l, consultant?.displayName ?? actor.displayName),
        blacklistOverrideReason: override?.reason ?? null,
        blacklistOverrideBy: override?.by ?? null,
      };
      await tx.update(quotations).set(values).where(eq(quotations.id, id));
      await withAudit(
        actor,
        "quotation.issue",
        "quotation",
        id,
        { status: "draft" },
        { number, total: priced.total, rateCardId: l.card.id, validUntil: validUntil.toISOString(), blacklistOverride: override?.reason ?? null, rewards: redemption, ...(customRates.length ? { customRate } : {}), ...(forms.length > 1 ? { trips: forms.length } : {}) },
        tx,
      );

      // A website request whose draft this is: now quoted (Phase 4).
      await tx
        .update(inquiries)
        .set({ status: "quoted", reviewedBy: actor.id, reviewedAt: now })
        .where(and(eq(inquiries.quotationId, id), eq(inquiries.status, "new")));
      // Rework lead for a client added in the quotation form (rework.md §2).
      await maybeSendStaffIntake(tx, id, actor.id);

      if (cur.revisedFromId) {
        const [old] = await tx.select().from(quotations).where(eq(quotations.id, cur.revisedFromId)).for("update");
        if (old && old.status !== "cancelled") {
          const note = `Revised by ${number}`;
          await tx.update(quotations).set({ status: "cancelled", statusNote: note }).where(eq(quotations.id, old.id));
          await withAudit(actor, "quotation.cancel", "quotation", old.id, { status: old.status }, { status: "cancelled", statusNote: note }, tx);
        }
      }
      return { id, number };
    });
  },
});

export const reviseQuotation = defineAction({
  permission: "quotes.manage",
  input: quoteIdSchema,
  handler: async (actor, { id }) => {
    return db.transaction(async (tx) => {
      const [src] = await tx.select().from(quotations).where(eq(quotations.id, id)).for("update");
      if (!src) throw new ActionError(404, "Quotation not found.");
      if (src.kind !== "formal" || src.status === "draft" || src.status === "cancelled") {
        throw new ActionError(409, "Only issued quotations can be revised.");
      }
      if (src.imported) throw new ActionError(409, "Imported quotations cannot be revised. Make a new quotation instead.");
      const [existing] = await tx
        .select({ id: quotations.id })
        .from(quotations)
        .where(and(eq(quotations.revisedFromId, id), eq(quotations.status, "draft")));
      if (existing) return { id: existing.id };
      const [row] = await tx
        .insert(quotations)
        .values({
          kind: "formal",
          status: "draft",
          service: src.service,
          clientId: src.clientId,
          clientName: src.clientName,
          vehicleId: src.vehicleId,
          bodyType: src.bodyType,
          category: src.category,
          startAt: src.startAt,
          endAt: src.endAt,
          inputs: src.inputs,
          snapshot: src.snapshot,
          notes: src.notes,
          revisedFromId: src.id,
          consultantId: actor.id,
          createdBy: actor.id,
        })
        .returning({ id: quotations.id });
      await withAudit(actor, "quotation.revise", "quotation", row.id, null, { revisedFrom: src.number }, tx);
      return { id: row.id };
    });
  },
});

/** An issued quotation; `allowExpired` also accepts one the nightly job marked expired. */
async function lockIssued(tx: DbOrTx, id: string, allowExpired = false) {
  const [cur] = await tx.select().from(quotations).where(eq(quotations.id, id)).for("update");
  if (!cur) throw new ActionError(404, "Quotation not found.");
  const ok = cur.status === "issued" || (allowExpired && cur.status === "expired");
  if (cur.kind !== "formal" || !ok) throw new ActionError(409, "Only issued quotations can change status.");
  return cur;
}

export const markLost = defineAction({
  permission: "quotes.manage",
  input: markLostSchema,
  handler: async (actor, { id, reason }) => {
    return db.transaction(async (tx) => {
      const cur = await lockIssued(tx, id, true);
      await tx.update(quotations).set({ status: "lost", statusNote: reason }).where(eq(quotations.id, id));
      await withAudit(actor, "quotation.lost", "quotation", id, { status: cur.status }, { status: "lost", statusNote: reason }, tx);
      return { id };
    });
  },
});

export const markAccepted = defineAction({
  permission: "quotes.manage",
  input: quoteIdSchema,
  handler: async (actor, { id }) => {
    return db.transaction(async (tx) => {
      const cur = await lockIssued(tx, id);
      if (effectiveStatus(cur) === "expired") throw new ActionError(409, "This quotation has expired. Revise it to issue an updated one.");
      await tx.update(quotations).set({ status: "accepted" }).where(eq(quotations.id, id));
      await withAudit(actor, "quotation.accepted", "quotation", id, { status: "issued" }, { status: "accepted" }, tx);
      return { id };
    });
  },
});

export const updateNotes = defineAction({
  permission: "quotes.manage",
  input: quoteIdSchema.extend({ notes: quoteFormSchema.shape.notes }),
  handler: async (actor, { id, notes }) => {
    return db.transaction(async (tx) => {
      const [cur] = await tx.select({ notes: quotations.notes }).from(quotations).where(eq(quotations.id, id)).for("update");
      if (!cur) throw new ActionError(404, "Quotation not found.");
      await tx.update(quotations).set({ notes: notes || null }).where(eq(quotations.id, id));
      // Phase 5: internal notes are audited too, so every quotation write has a trail.
      await withAudit(actor, "quotation.notes", "quotation", id, { notes: cur.notes }, { notes: notes || null }, tx);
      return { id };
    });
  },
});

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export type QuotationView = QuotationRow & {
  effective: EffectiveStatus;
  consultantName: string | null;
  /** Null for imported history quotations (no form inputs). */
  form: QuoteForm | null;
  revisedFromNumber: string | null;
  revisedById: string | null;
  client: { id: string; fullName: string; isBlacklisted: boolean; blacklistReason: string | null; firstRentalAt: Date | null; clientType: "individual" | "corporate"; email: string | null } | null;
  rateCardVersion: number | null;
  overrideByName: string | null;
};

export async function getQuotation(id: string): Promise<QuotationView | null> {
  const [row] = await db.select().from(quotations).where(eq(quotations.id, id));
  if (!row) return null;
  return toView(row);
}

async function toView(row: QuotationRow): Promise<QuotationView> {
  const [consultant, client, revisedFrom, revisedBy, card, overrideBy] = await Promise.all([
    row.consultantId ? db.select({ displayName: user.displayName }).from(user).where(eq(user.id, row.consultantId)) : Promise.resolve([]),
    row.clientId
      ? db
          .select({ id: clients.id, fullName: clients.fullName, isBlacklisted: clients.isBlacklisted, blacklistReason: clients.blacklistReason, firstRentalAt: clients.firstRentalAt, clientType: clients.clientType, email: clients.email })
          .from(clients)
          .where(eq(clients.id, row.clientId))
      : Promise.resolve([]),
    row.revisedFromId ? db.select({ number: quotations.number }).from(quotations).where(eq(quotations.id, row.revisedFromId)) : Promise.resolve([]),
    db.select({ id: quotations.id }).from(quotations).where(eq(quotations.revisedFromId, row.id)).orderBy(desc(quotations.createdAt)).limit(1),
    row.rateCardId ? db.select({ version: rateCards.version }).from(rateCards).where(eq(rateCards.id, row.rateCardId)) : Promise.resolve([]),
    row.blacklistOverrideBy ? db.select({ displayName: user.displayName }).from(user).where(eq(user.id, row.blacklistOverrideBy)) : Promise.resolve([]),
  ]);
  return {
    ...row,
    effective: effectiveStatus(row),
    consultantName: consultant[0]?.displayName ?? null,
    form: row.imported ? null : quoteFormSchema.parse(upgradeStoredForm(row.inputs, row.result)),
    revisedFromNumber: revisedFrom[0]?.number ?? null,
    revisedById: revisedBy[0]?.id ?? null,
    client: client[0] ?? null,
    rateCardVersion: card[0]?.version ?? null,
    overrideByName: overrideBy[0]?.displayName ?? null,
  };
}

/** Client-facing document from a stored row (issued/quick only; needs a result). */
/** `catalog`: vehicle rows of the card the quotation was priced with (`catalogOfCard(row.rateCardId)`), for row labels. */
export function toDoc(row: QuotationRow, business: Business, catalog: VehicleCatalog = BUILT_IN_CATALOG): QuoteDoc | null {
  if (!row.result || !row.startAt || !row.endAt || !row.bodyType) return null;
  const snap = (row.snapshot ?? {}) as Partial<QuoteSnapshot>;
  const trips = storedTrips(row).map((t): DocTrip => {
    const category = (t.category as Category | null) ?? null;
    const vehicleName = t.no === 1 ? (snap.vehicleName ?? null) : null;
    return {
      no: t.no,
      startAt: t.startAt,
      endAt: t.endAt,
      vehicleLabel: vehicleLabel(vehicleName, t.bodyType, category, catalog),
      vehicleName,
      bodyLabel: bodyLabel(t.bodyType, null, catalog),
      categoryLabel: category ? categoryLabel(catalog, t.bodyType, category) : null,
      form: t.form,
      result: clientResult(t.result),
    };
  });
  const { no: _no, ...first } = trips[0];
  void _no;
  return {
    ...first,
    number: row.number,
    kind: row.kind,
    service: row.service,
    status: effectiveStatus(row),
    issuedAt: row.issuedAt,
    validUntil: row.validUntil,
    business,
    consultantName: snap.consultantName ?? null,
    clientName: snap.clientName ?? row.clientName,
    clientFbName: snap.clientFbName ?? null,
    ...(trips.length > 1 ? { trips, result: combineResults(trips.map((t) => t.result)) } : {}),
  };
}

export async function getDocById(id: string): Promise<{ row: QuotationRow; doc: QuoteDoc } | null> {
  const [row] = await db.select().from(quotations).where(eq(quotations.id, id));
  if (!row) return null;
  const doc = toDoc(row, (await getSettings()).business, await catalogOfCard(row.rateCardId));
  return doc ? { row, doc: await withReservation(doc, row.id) } : null;
}

/** Booking statuses that make the client copy say "Confirmed". */
const CONFIRMED_BOOKING = ["confirmed", "released", "returned", "closed"] as const;

/** Mark the document confirmed when its booking (every live booking of a combined quotation) is confirmed or later. */
async function withReservation(doc: QuoteDoc, quotationId: string): Promise<QuoteDoc> {
  const rows = await db.select({ status: bookings.status }).from(bookings).where(eq(bookings.quotationId, quotationId));
  const live = rows.filter((b) => b.status !== "cancelled" && b.status !== "no_show");
  return { ...doc, reservationConfirmed: live.length > 0 && live.every((b) => (CONFIRMED_BOOKING as readonly string[]).includes(b.status)) };
}

/** Public share link: formal, issued at least once, matching token. */
export async function getByShareToken(token: string): Promise<{ row: QuotationRow; doc: QuoteDoc } | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await db.select().from(quotations).where(eq(quotations.shareToken, token));
  if (!row || row.kind !== "formal" || !row.issuedAt) return null;
  const doc = toDoc(row, (await getSettings()).business, await catalogOfCard(row.rateCardId));
  return doc ? { row, doc: await withReservation(doc, row.id) } : null;
}

/** Share link lifetime (PLAN §6.5): until 30 days after valid_until. */
export const SHARE_GRACE_DAYS = 30;
export function shareLinkOpen(row: Pick<QuotationRow, "status" | "validUntil">, now = new Date()): boolean {
  if (row.status === "cancelled") return false;
  if (!row.validUntil) return false;
  return now.getTime() <= row.validUntil.getTime() + SHARE_GRACE_DAYS * 86_400_000;
}

function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function statusCondition(status: QuoteListQuery["status"], now: Date): SQL | undefined {
  switch (status) {
    case "all":
      return undefined;
    case "issued":
      return and(eq(quotations.status, "issued"), gte(quotations.validUntil, now));
    case "expired":
      return or(eq(quotations.status, "expired"), and(eq(quotations.status, "issued"), lt(quotations.validUntil, now)));
    default:
      return eq(quotations.status, status);
  }
}

const listColumns = {
  id: quotations.id,
  number: quotations.number,
  kind: quotations.kind,
  service: quotations.service,
  status: quotations.status,
  clientName: quotations.clientName,
  bodyType: quotations.bodyType,
  category: quotations.category,
  startAt: quotations.startAt,
  totalCentavos: quotations.totalCentavos,
  /** Trips on the quotation (1 unless combined). */
  tripCount: sql<number>`1 + coalesce(jsonb_array_length(${quotations.extraTrips}), 0)`.mapWith(Number),
  validUntil: quotations.validUntil,
  issuedAt: quotations.issuedAt,
  createdAt: quotations.createdAt,
  consultantName: user.displayName,
};

export type QuoteListRow = Awaited<ReturnType<typeof listQuotations>>["rows"][number];

export async function listQuotations(query: QuoteListQuery, now = new Date()) {
  const conds: SQL[] = [];
  const st = statusCondition(query.status, now);
  if (st) conds.push(st);
  if (query.service !== "all") conds.push(eq(quotations.service, query.service));
  if (query.kind !== "all") conds.push(eq(quotations.kind, query.kind));
  if (query.consultant !== "all") conds.push(eq(quotations.consultantId, query.consultant));
  if (query.from) conds.push(gte(quotations.createdAt, manilaToUtc(query.from)));
  if (query.to) conds.push(lt(quotations.createdAt, manilaToUtc(addDaysToKey(query.to, 1))));
  if (query.q) {
    const like = `%${escapeLike(query.q)}%`;
    conds.push(or(ilike(quotations.number, like), ilike(quotations.clientName, like))!);
  }
  const where = conds.length ? and(...conds) : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select(listColumns)
      .from(quotations)
      .leftJoin(user, eq(user.id, quotations.consultantId))
      .where(where)
      .orderBy(desc(quotations.createdAt))
      .limit(QUOTES_PAGE_SIZE)
      .offset((query.page - 1) * QUOTES_PAGE_SIZE),
    db.select({ total: sql<number>`count(*)::int` }).from(quotations).where(where),
  ]);
  return { rows: rows.map((r) => ({ ...r, effective: effectiveStatus(r, now) })), total };
}

export async function listConsultants() {
  return db
    .select({ id: user.id, displayName: user.displayName })
    .from(user)
    .where(inArray(user.role, ["super_admin", "admin", "sales"]))
    .orderBy(asc(user.displayName));
}

export async function dashboardData(actor: CurrentUser, now = new Date()) {
  const dayStart = startOfManilaDay(now);
  const soon = new Date(now.getTime() + 6 * 3_600_000);
  const q = () => db.select(listColumns).from(quotations).leftJoin(user, eq(user.id, quotations.consultantId));
  const [mine, expiring, recent] = await Promise.all([
    q()
      .where(and(eq(quotations.consultantId, actor.id), gte(quotations.createdAt, dayStart)))
      .orderBy(desc(quotations.createdAt)),
    q()
      .where(and(eq(quotations.status, "issued"), eq(quotations.kind, "formal"), gte(quotations.validUntil, now), lt(quotations.validUntil, soon)))
      .orderBy(asc(quotations.validUntil)),
    q().orderBy(desc(quotations.createdAt)).limit(10),
  ]);
  const withStatus = <T extends { status: EffectiveStatus; validUntil: Date | null }>(rows: T[]) =>
    rows.map((r) => ({ ...r, effective: effectiveStatus(r, now) }));
  return { mine: withStatus(mine), expiring: withStatus(expiring), recent: withStatus(recent) };
}

// ---------------------------------------------------------------------------
// Pickers
// ---------------------------------------------------------------------------

export async function listVehiclesForQuotes() {
  return db
    .select({ id: vehicles.id, displayName: vehicles.displayName, plate: vehicles.plate, bodyType: vehicles.bodyType, category: vehicles.category, fuelType: vehicles.fuelType })
    .from(vehicles)
    .where(eq(vehicles.active, true))
    .orderBy(asc(vehicles.sortOrder), asc(vehicles.displayName));
}

export async function defaultFuelPrices() {
  return (await getSettings()).fuel_prices_centavos;
}

/** Client picker on the quotation form (top matches). */
export const searchClientsForQuote = defineAction({
  permission: "clients.view",
  input: quoteIdSchema.pick({}).extend({ q: quoteFormSchema.shape.clientName }),
  handler: async (_actor, { q }): Promise<ClientHit[]> => {
    if (!q) return [];
    const { rows } = await searchClients({ q, page: 1, blacklisted: "all" });
    return rows.slice(0, 10).map((c) => ({
      id: c.id,
      fullName: c.fullName,
      fbName: c.fbName,
      phone: c.phone,
      isBlacklisted: c.isBlacklisted,
      isRepeat: c.firstRentalAt !== null,
      clientType: c.clientType,
    }));
  },
});
