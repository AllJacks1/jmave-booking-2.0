/**
 * Rate card data (pricing.md §1–§3), stored as `rate_cards.data` jsonb.
 * Every amount is integer centavos; percentages are basis points
 * (350 = 3.5%). The zod schema is the only gate into the DB.
 */
import { z } from "zod";
import { addOnIssues, addOnsSchema, MAX_DRIVER_BANDS } from "./add-ons";
import { customVehicleIssues, customVehiclesSchema, vehicleCatalog } from "./catalog";
import {
  DEFAULT_HOUR_TIERS,
  FULL_DAY_HOURS,
  hourTierIssue,
  hourTiersSchema,
  TIER_KEY_RE,
  tierKey,
  upgradeHourTiers,
  type TierService,
} from "./hour-tiers";
import { SERVICE_AREAS } from "./types";

const num = () => z.number({ error: "Enter a number" });
const centavos = num().int("Whole centavos only").min(0, "Cannot be negative");
const bps = num().int().min(0).max(10_000);
const positive = num().positive("Must be more than 0");

/** Keyed by body type / rate row; the keys are checked against the card's vehicle rows below. */
const byBody = <T extends z.ZodType>(v: T) => z.record(z.string(), v);
const byRateKey = <T extends z.ZodType>(v: T) => z.record(z.string(), v);

/** Tables keyed by body type, and by rate row (body type + category). */
export const BODY_TABLES = [
  "vehicleClasses",
  "selfDrive.hourlyExtension",
  "withDriver.longTerm",
  "withDriver.excessHourRates",
  "withDriver.unused.pickupDropoffRate",
] as const;
export const ROW_TABLES = [
  "selfDrive.daily",
  "selfDrive.additionalHours",
  "withDriver.daily",
  "withDriver.additionalHoursCar",
] as const;

export const vehicleClassSchema = z.object({
  kmPerLiter: positive,
  carwash: centavos,
  cdwPerDay: centavos,
  excessPerKm: centavos,
});

/** One price per hour tier (`h24`, `h8`, …); the keys are checked against the service's tiers below. */
const tierPrices = z.record(z.string().regex(TIER_KEY_RE, "Not an hour tier"), centavos);

/** One fee per distance band; the length must match `bandMaxKm` (checked below). */
const bandRow = z.array(centavos).min(1).max(MAX_DRIVER_BANDS);

export const rateCardDataSchema = z.preprocess(
  upgradeHourTiers,
  z
  .object({
    /** Body types and categories added on this card (catalog.ts). Missing on older cards = none. */
    customVehicles: customVehiclesSchema.optional(),
    /** Shared by both services (FORMULA!H64:M71, FORMULA WDRIVER!C44:H51). */
    vehicleClasses: byBody(vehicleClassSchema),
    mileageAllowanceKmPerDay: positive,

    selfDrive: z.object({
      /** Consecutive-hours packages, ascending, 24 included (hour-tiers.ts). Missing = 8, 12, 24. */
      hourTiers: hourTiersSchema.optional(),
      /** Per rate row, one price per hour tier. */
      daily: byRateKey(tierPrices),
      /** Additional hours block (one extra partial day), one price per tier under 24h. */
      additionalHours: byRateKey(tierPrices),
      hourlyExtension: byBody(centavos),
      /** Taken off the daily rate when the 7-day discount applies (days > 6). */
      sevenDayDiscountPerDay: centavos,
      sevenDayMinDays: z.number().int().min(1),
      otPremium: z.object({ evening: centavos, overnight: centavos }),
      beyondOperatingHoursPerDay: centavos,
      newClientDiscountBps: bps,
      promos: z.object({
        aprilTiered: z.object({
          shortBps: bps,
          longBps: bps,
          /** Days at which the long rate starts (5). */
          longFromDays: z.number().int().min(1),
        }),
        citySaver: centavos,
        citySaverPlus: centavos,
      }),
      /** Optional flat fees per booking, ticked on the quotation (add-ons.ts). Missing = none. */
      addOns: addOnsSchema.optional(),
    }),

    withDriver: z.object({
      /** Consecutive-hours packages, ascending, 24 included (hour-tiers.ts). Missing = 8, 10, 12, 24. */
      hourTiers: hourTiersSchema.optional(),
      /** 1–14 day trips, one price per hour tier. */
      daily: byRateKey(tierPrices),
      /** Per day for 15–29 days and 30+ days, by service area. */
      longTerm: byBody(
        z.record(z.enum(SERVICE_AREAS), z.object({ d30: centavos, d15to29: centavos })),
      ),
      longTermFromDays: z.number().int().min(2),
      longTermFullFromDays: z.number().int().min(2),
      /** One price per tier under 24h. */
      additionalHoursCar: byRateKey(tierPrices),
      /**
       * One row of band fees per hour tier (`h8: [...]`, read with
       * `driverFeeRow`); the keys are checked against the tiers below.
       */
      driverFee: z
        .object({
          /** Upper km bound of each one-way distance band, ascending. Above the last uses the last. */
          bandMaxKm: z.array(positive).min(1, "Needs at least one band").max(MAX_DRIVER_BANDS, `${MAX_DRIVER_BANDS} bands at most`),
          /** `true` for bands added in the app (removable); missing = none added. */
          addedBands: z.array(z.boolean()).optional(),
        })
        .catchall(bandRow),
      workingHourFee: centavos,
      workingHourMaxKm: positive,
      holidayMultiplier: z.number().int().min(1).max(5),
      standbyDeduction: centavos,
      serviceFee: centavos,
      /** Round lines 1–11 up to this step (₱100). */
      roundingStep: z.number().int().min(1),
      /** Fuel km factor ×10 (22 = 2.2: round trip + 10%). */
      fuelFactorTenths: z.number().int().min(10).max(50),
      nightDiffBps: bps,
      /** Excess-hour rates printed on the client copy ("Supplemental charges"). */
      excessHourRates: byBody(z.object({ rentersFuel: centavos, allIn: centavos })),
      /** Stored, not used by the engine (PLAN Q4). */
      unused: z.object({
        pickupDropoffRate: byBody(centavos),
        vanDistanceRate: z.object({ upTo150Km: centavos, above150Km: centavos }),
      }),
      /** Optional flat fees per booking, ticked on the quotation (add-ons.ts). Missing = none. */
      addOns: addOnsSchema.optional(),
    }),
  })
  .superRefine((card, ctx) => {
    if (card.customVehicles) {
      for (const issue of customVehicleIssues(card.customVehicles)) ctx.addIssue({ code: "custom", ...issue });
    }
    // Every vehicle row has values in every table, and no table has rows the card does not list.
    const catalog = vehicleCatalog(card);
    const expect = (table: string, keys: string[]) => {
      const path = table.split(".");
      const rec = path.reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], card) as Record<string, unknown>;
      for (const k of keys) {
        if (!(k in rec)) ctx.addIssue({ code: "custom", path: [...path, k], message: "Fill in this vehicle row" });
      }
      for (const k of Object.keys(rec)) {
        if (!keys.includes(k)) ctx.addIssue({ code: "custom", path: [...path, k], message: "Not a vehicle row on this card" });
      }
    };
    for (const t of BODY_TABLES) expect(t, catalog.bodies.map((b) => b.key));
    for (const t of ROW_TABLES) expect(t, catalog.rows.map((r) => r.key));

    for (const service of ["selfDrive", "withDriver"] as const) {
      for (const { index, message } of addOnIssues(card[service].addOns ?? [])) {
        ctx.addIssue({ code: "custom", path: [service, "addOns", index, "label"], message });
      }
    }

    // Hour tiers: valid lists, and one price per tier (blocks: per tier under 24h) in every row.
    for (const service of ["selfDrive", "withDriver"] as const satisfies readonly TierService[]) {
      const tiers = card[service].hourTiers ?? [...DEFAULT_HOUR_TIERS[service]];
      const issue = hourTierIssue(tiers);
      if (issue) ctx.addIssue({ code: "custom", path: [service, "hourTiers"], message: issue });
      const all = tiers.map(tierKey);
      const blocks = tiers.filter((h) => h < FULL_DAY_HOURS).map(tierKey);
      const tables = service === "selfDrive" ? (["daily", "additionalHours"] as const) : (["daily", "additionalHoursCar"] as const);
      tables.forEach((t, i) => {
        const keys = i === 0 ? all : blocks;
        const rec = (card[service] as unknown as Record<string, Record<string, Record<string, number>>>)[t];
        for (const [row, prices] of Object.entries(rec)) {
          for (const k of keys) {
            if (!(k in prices)) ctx.addIssue({ code: "custom", path: [service, t, row, k], message: "Fill in this price" });
          }
          for (const k of Object.keys(prices)) {
            if (!keys.includes(k)) ctx.addIssue({ code: "custom", path: [service, t, row, k], message: "Not an hour tier on this card" });
          }
        }
      });
    }

    const fee = card.withDriver.driverFee;
    const bands = fee.bandMaxKm;
    const wdTiers = (card.withDriver.hourTiers ?? DEFAULT_HOUR_TIERS.withDriver).map(tierKey);
    for (const t of wdTiers) {
      const row = fee[t] as number[] | undefined;
      if (!row) ctx.addIssue({ code: "custom", path: ["withDriver", "driverFee", t], message: "Fill in this hour tier" });
      else if (row.length !== bands.length) {
        ctx.addIssue({ code: "custom", path: ["withDriver", "driverFee", t], message: `Needs ${bands.length} bands` });
      }
    }
    for (const k of Object.keys(fee)) {
      if (k !== "bandMaxKm" && k !== "addedBands" && !wdTiers.includes(k)) {
        ctx.addIssue({ code: "custom", path: ["withDriver", "driverFee", k], message: "Not an hour tier on this card" });
      }
    }
    if (fee.addedBands && fee.addedBands.length !== bands.length) {
      ctx.addIssue({ code: "custom", path: ["withDriver", "driverFee", "addedBands"], message: `Needs ${bands.length} flags` });
    }
    for (let i = 1; i < bands.length; i++) {
      if (bands[i] <= bands[i - 1]) {
        ctx.addIssue({
          code: "custom",
          path: ["withDriver", "driverFee", "bandMaxKm", i],
          message: "Bands must go up",
        });
      }
    }
  }),
);

export type RateCardData = z.infer<typeof rateCardDataSchema>;

/** Driver fees of one With Driver hour tier, one per distance band (empty when the card has no such tier). */
export function driverFeeRow(card: Pick<RateCardData, "withDriver">, hours: number): number[] {
  const row = (card.withDriver.driverFee as Record<string, unknown>)[tierKey(hours)];
  return Array.isArray(row) ? (row as number[]) : [];
}
export type VehicleClass = z.infer<typeof vehicleClassSchema>;

/** Flatten a rate card into `path → value` pairs (for diffs and self-checks). */
export function flattenRateCard(value: unknown, prefix = ""): Map<string, number | string | boolean> {
  const out = new Map<string, number | string | boolean>();
  const walk = (v: unknown, path: string) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
    } else if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") {
      out.set(path, v);
    }
  };
  walk(value, prefix);
  return out;
}

export type RateCardDiff = { path: string; before: unknown; after: unknown };

/** Every leaf that differs between two cards. */
export function diffRateCards(a: unknown, b: unknown): RateCardDiff[] {
  const fa = flattenRateCard(a);
  const fb = flattenRateCard(b);
  const paths = new Set([...fa.keys(), ...fb.keys()]);
  const diffs: RateCardDiff[] = [];
  for (const path of [...paths].sort()) {
    if (fa.get(path) !== fb.get(path)) {
      diffs.push({ path, before: fa.get(path), after: fb.get(path) });
    }
  }
  return diffs;
}
