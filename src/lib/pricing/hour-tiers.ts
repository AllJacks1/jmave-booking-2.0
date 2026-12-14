/**
 * Hour tiers of a rate card, per service (`selfDrive.hourTiers`,
 * `withDriver.hourTiers`): the consecutive-hours packages a daily rate is
 * priced for. Pure module (the editor calls these, the zod schema checks the
 * result).
 *
 * - Every tier has a price in the service's daily table (`h<hours>` keys).
 * - Tiers under 24h are also the additional-hours blocks (one extra partial
 *   day): Self-Drive `additionalHours`, With Driver `additionalHoursCar` and
 *   the driver-fee rows.
 * - With Driver: every tier has a driver-fee row (one fee per distance band).
 * - 24h is always a tier: multi-day rentals bill whole 24h days.
 *
 * Missing on cards saved before tiers could be edited = the old fixed tiers.
 */
import { z } from "zod";
import type { RateCardData } from "./rate-card";

export type TierService = "selfDrive" | "withDriver";

export const FULL_DAY_HOURS = 24;
export const MAX_HOUR_TIERS = 8;

/** Tiers of cards saved before tiers could be edited. */
export const DEFAULT_HOUR_TIERS: Record<TierService, readonly number[]> = {
  selfDrive: [8, 12, 24],
  withDriver: [8, 10, 12, 24],
};

export const hourTiersSchema = z
  .array(z.number().int("Whole hours only").min(1, "At least 1 hour").max(FULL_DAY_HOURS, "24 hours at most"))
  .min(1)
  .max(MAX_HOUR_TIERS, `${MAX_HOUR_TIERS} hour tiers at most`);

export const TIER_KEY_RE = /^h([1-9]|1\d|2[0-4])$/;

/** `8` → `h8`: the key of a tier in the price tables. */
export function tierKey(hours: number): string {
  return `h${hours}`;
}

/** Hour tiers of a service, ascending. */
export function hourTiersOf(card: Pick<RateCardData, TierService> | null | undefined, service: TierService): number[] {
  return [...(card?.[service].hourTiers ?? DEFAULT_HOUR_TIERS[service])];
}

/** Additional-hours blocks of a service: its tiers under 24h. */
export function blockTiersOf(card: Pick<RateCardData, TierService> | null | undefined, service: TierService): number[] {
  return hourTiersOf(card, service).filter((h) => h < FULL_DAY_HOURS);
}

/** Smallest tier that covers `minutes`, or undefined when none does. */
export function tierCovering(tiers: readonly number[], minutes: number): number | undefined {
  return [...tiers].sort((a, b) => a - b).find((h) => h * 60 >= minutes);
}

/** Why a tier list is not valid, or null. */
export function hourTierIssue(tiers: readonly number[]): string | null {
  for (let i = 1; i < tiers.length; i++) {
    if (tiers[i] <= tiers[i - 1]) return "Hour tiers must go up, each once";
  }
  if (!tiers.includes(FULL_DAY_HOURS)) return "24h must stay a tier";
  return null;
}

/** Tables with one price per tier (all tiers) and per block (tiers under 24h). */
const TABLES: Record<TierService, { all: string[]; blocks: string[] }> = {
  selfDrive: { all: ["selfDrive.daily"], blocks: ["selfDrive.additionalHours"] },
  withDriver: { all: ["withDriver.daily"], blocks: ["withDriver.additionalHoursCar"] },
};

type Rec = Record<string, Record<string, unknown>>;

function table(data: unknown, path: string): Rec {
  return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], data) as Rec;
}

/**
 * The card with a new hour tier (prices blank, fill them in), or why it
 * cannot be added. A tier under 24h is also a new additional-hours block.
 */
export function addHourTier(
  data: RateCardData,
  service: TierService,
  hours: number,
): { data: RateCardData } | { error: string } {
  if (!Number.isInteger(hours) || hours < 1 || hours >= FULL_DAY_HOURS) {
    return { error: "Enter whole hours from 1 to 23." };
  }
  const tiers = hourTiersOf(data, service);
  if (tiers.includes(hours)) return { error: `There is already a ${hours}h tier.` };
  if (tiers.length >= MAX_HOUR_TIERS) return { error: `${MAX_HOUR_TIERS} hour tiers at most.` };
  const next = structuredClone(data);
  next[service].hourTiers = [...tiers, hours].sort((a, b) => a - b);
  const key = tierKey(hours);
  for (const path of [...TABLES[service].all, ...TABLES[service].blocks]) {
    for (const row of Object.values(table(next, path))) row[key] = null;
  }
  if (service === "withDriver") {
    const fee = next.withDriver.driverFee as Record<string, unknown>;
    fee[key] = next.withDriver.driverFee.bandMaxKm.map(() => null);
  }
  return { data: next };
}

/** The card without an hour tier and its prices. 24h stays. */
export function removeHourTier(
  data: RateCardData,
  service: TierService,
  hours: number,
): { data: RateCardData } | { error: string } {
  if (hours === FULL_DAY_HOURS) return { error: "24h stays: rentals of more than one day bill whole 24h days." };
  const tiers = hourTiersOf(data, service);
  if (!tiers.includes(hours)) return { error: `There is no ${hours}h tier.` };
  const next = structuredClone(data);
  next[service].hourTiers = tiers.filter((h) => h !== hours);
  const key = tierKey(hours);
  for (const path of [...TABLES[service].all, ...TABLES[service].blocks]) {
    for (const row of Object.values(table(next, path))) delete row[key];
  }
  if (service === "withDriver") delete (next.withDriver.driverFee as Record<string, unknown>)[key];
  return { data: next };
}

/**
 * Bring a stored card up to the current shape (run before the schema):
 * With Driver cards from before tiers could be edited have 8h and 12h car
 * blocks only, while the 10h tier is now a block too. The 10h block takes
 * the 12h block's price (never less than before for the same hours).
 */
export function upgradeHourTiers(raw: unknown): unknown {
  const card = raw as { withDriver?: { hourTiers?: unknown; additionalHoursCar?: Record<string, Record<string, unknown>> } };
  const wd = card?.withDriver;
  if (!wd || wd.hourTiers !== undefined || !wd.additionalHoursCar || typeof wd.additionalHoursCar !== "object") {
    return raw;
  }
  const blocks: Record<string, Record<string, unknown>> = {};
  for (const [row, v] of Object.entries(wd.additionalHoursCar)) {
    blocks[row] = v && typeof v === "object" && !("h10" in v) ? { ...v, h10: v.h12 } : v;
  }
  return { ...card, withDriver: { ...wd, additionalHoursCar: blocks } };
}
