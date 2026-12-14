/**
 * Rate card data (pricing.md §1–§3), stored as `rate_cards.data` jsonb.
 * Every amount is integer centavos; percentages are basis points
 * (350 = 3.5%). The zod schema is the only gate into the DB.
 */
import { z } from "zod";
import { addOnIssues, addOnsSchema, MAX_DRIVER_BANDS } from "./add-ons";
import { customVehicleIssues, customVehiclesSchema, vehicleCatalog } from "./catalog";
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

const sdDailySchema = z.object({ h24: centavos, h12: centavos, h8: centavos });
const wdDailySchema = z.object({ h24: centavos, h12: centavos, h10: centavos, h8: centavos });
const blockSchema = z.object({ h8: centavos, h12: centavos });

/** One fee per distance band; the length must match `bandMaxKm` (checked below). */
const bandRow = z.array(centavos).min(1).max(MAX_DRIVER_BANDS);

export const rateCardDataSchema = z
  .object({
    /** Body types and categories added on this card (catalog.ts). Missing on older cards = none. */
    customVehicles: customVehiclesSchema.optional(),
    /** Shared by both services (FORMULA!H64:M71, FORMULA WDRIVER!C44:H51). */
    vehicleClasses: byBody(vehicleClassSchema),
    mileageAllowanceKmPerDay: positive,

    selfDrive: z.object({
      daily: byRateKey(sdDailySchema),
      /** Additional hours block (one extra partial day). Categorised rows follow their category's 8h/12h rate. */
      additionalHours: byRateKey(blockSchema),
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
      /** 1–14 day trips. */
      daily: byRateKey(wdDailySchema),
      /** Per day for 15–29 days and 30+ days, by service area. */
      longTerm: byBody(
        z.record(z.enum(SERVICE_AREAS), z.object({ d30: centavos, d15to29: centavos })),
      ),
      longTermFromDays: z.number().int().min(2),
      longTermFullFromDays: z.number().int().min(2),
      additionalHoursCar: byRateKey(blockSchema),
      driverFee: z.object({
        /** Upper km bound of each one-way distance band, ascending. Above the last uses the last. */
        bandMaxKm: z.array(positive).min(1, "Needs at least one band").max(MAX_DRIVER_BANDS, `${MAX_DRIVER_BANDS} bands at most`),
        h8: bandRow,
        h10: bandRow,
        h12: bandRow,
        h24: bandRow,
        /** `true` for bands added in the app (removable); missing = none added. */
        addedBands: z.array(z.boolean()).optional(),
      }),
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

    const fee = card.withDriver.driverFee;
    const bands = fee.bandMaxKm;
    for (const t of ["h8", "h10", "h12", "h24"] as const) {
      if (fee[t].length !== bands.length) {
        ctx.addIssue({ code: "custom", path: ["withDriver", "driverFee", t], message: `Needs ${bands.length} bands` });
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
  });

export type RateCardData = z.infer<typeof rateCardDataSchema>;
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
