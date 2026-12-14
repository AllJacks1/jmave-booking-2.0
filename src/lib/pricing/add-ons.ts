/**
 * Rows Super Admin adds to the rule tables of a rate card:
 *
 * - Add-on fees (`selfDrive.addOns`, `withDriver.addOns`): a named flat
 *   amount per booking. Staff tick it on the quotation form; the engine adds
 *   one line (code `add_on`). Missing on older cards = none.
 * - Driver-fee distance bands: a column of the With Driver driver-fee table.
 *   `driverFee.addedBands[i]` marks bands added in the app (only those can be
 *   removed); missing = none added.
 *
 * Pure module (the editor calls these, the zod schema checks the result).
 */
import { z } from "zod";
import { humanizeKey, ROW_KEY_RE, slugKey } from "./catalog";
import { hourTiersOf, tierKey } from "./hour-tiers";
import type { RateCardData } from "./rate-card";
import type { PriceLine } from "./types";

export const MAX_ADD_ONS = 20;
export const MAX_DRIVER_BANDS = 20;

export const addOnSchema = z.object({
  key: z.string().max(40).regex(ROW_KEY_RE, "Letters, digits and single hyphens only"),
  label: z.string().trim().min(1, "Required").max(60, "60 characters at most"),
  /** Centavos, per booking. */
  amount: z.number({ error: "Enter a number" }).int("Whole centavos only").min(0, "Cannot be negative"),
});
export const addOnsSchema = z.array(addOnSchema).max(MAX_ADD_ONS, `${MAX_ADD_ONS} fees at most`);
export type AddOn = z.infer<typeof addOnSchema>;

/** Ticked add-on keys in engine and form input. */
export const addOnKeysSchema = z.array(z.string().max(40).regex(ROW_KEY_RE)).max(MAX_ADD_ONS).default([]);

export type AddOnService = "selfDrive" | "withDriver";

export function addOnsOf(card: Pick<RateCardData, AddOnService>, service: AddOnService): AddOn[] {
  return card[service].addOns ?? [];
}

/** Duplicate keys or names within one service's list. */
export function addOnIssues(list: AddOn[]): { index: number; message: string }[] {
  const seen = new Set<string>();
  const issues: { index: number; message: string }[] = [];
  list.forEach((a, index) => {
    const name = a.label.trim().toLowerCase();
    if (seen.has(a.key) || seen.has(`label:${name}`)) issues.push({ index, message: "Another fee has this name" });
    seen.add(a.key);
    seen.add(`label:${name}`);
  });
  return issues;
}

/** The card with a new add-on fee, or why it cannot be added. Amount in centavos (null = blank, fill in later). */
export function addAddOn(
  data: RateCardData,
  service: AddOnService,
  label: string,
  amount: number | null,
): { data: RateCardData } | { error: string } {
  const name = label.trim().replace(/\s+/g, " ");
  const key = slugKey(name);
  if (!name || !key) return { error: "Enter a name with at least one letter or digit." };
  if (name.length > 60) return { error: "Keep the name to 60 characters." };
  const list = addOnsOf(data, service);
  if (list.length >= MAX_ADD_ONS) return { error: `A service can have ${MAX_ADD_ONS} fees at most.` };
  if (list.some((a) => a.key === key || a.label.toLowerCase() === name.toLowerCase())) {
    return { error: `There is already a "${name}" fee.` };
  }
  const next = structuredClone(data);
  next[service].addOns = [...list, { key, label: name, amount: amount as number }];
  return { data: next };
}

export function removeAddOn(data: RateCardData, service: AddOnService, key: string): RateCardData {
  const next = structuredClone(data);
  next[service].addOns = addOnsOf(data, service).filter((a) => a.key !== key);
  return next;
}

/** Whether band `i` was added in the app (built-in bands cannot be removed). */
export function isAddedBand(data: RateCardData, i: number): boolean {
  return data.withDriver.driverFee.addedBands?.[i] === true;
}

/** The card with a new distance band (fees blank), placed by its upper km. */
export function addDriverBand(data: RateCardData, maxKm: number): { data: RateCardData; index: number } | { error: string } {
  const fee = data.withDriver.driverFee;
  if (!Number.isFinite(maxKm) || maxKm <= 0) return { error: "Enter the band's upper km (more than 0)." };
  if (fee.bandMaxKm.length >= MAX_DRIVER_BANDS) return { error: `${MAX_DRIVER_BANDS} bands at most.` };
  if (fee.bandMaxKm.includes(maxKm)) return { error: `There is already a band up to ${maxKm} km.` };
  const at = fee.bandMaxKm.findIndex((km) => km > maxKm);
  const index = at === -1 ? fee.bandMaxKm.length : at;
  const next = structuredClone(data);
  const f = next.withDriver.driverFee;
  const added = fee.bandMaxKm.map((_, i) => isAddedBand(data, i));
  f.bandMaxKm.splice(index, 0, maxKm);
  for (const h of hourTiersOf(data, "withDriver")) (f[tierKey(h)] as number[]).splice(index, 0, null as unknown as number);
  added.splice(index, 0, true);
  f.addedBands = added;
  return { data: next, index };
}

/** The card without an added band. */
export function removeDriverBand(data: RateCardData, index: number): { data: RateCardData } | { error: string } {
  if (!isAddedBand(data, index)) return { error: "Only bands added here can be removed." };
  const next = structuredClone(data);
  const f = next.withDriver.driverFee;
  f.bandMaxKm.splice(index, 1);
  for (const h of hourTiersOf(data, "withDriver")) (f[tierKey(h)] as number[]).splice(index, 1);
  f.addedBands = (f.addedBands ?? []).filter((_, i) => i !== index);
  if (!f.addedBands.some(Boolean)) delete f.addedBands;
  return { data: next };
}

/**
 * One line per ticked add-on (code `add_on`, amount per booking), in the
 * card's order. A key the card no longer has is not charged (warning).
 */
export function addOnLines(
  card: Pick<RateCardData, AddOnService>,
  service: AddOnService,
  keys: readonly string[],
): { lines: PriceLine[]; warnings: string[] } {
  const list = addOnsOf(card, service);
  const wanted = new Set(keys);
  const lines: PriceLine[] = list
    .filter((a) => wanted.has(a.key))
    .map((a) => ({ code: "add_on", label: a.label, remark: "Per booking", amount: a.amount }));
  const warnings = [...wanted]
    .filter((k) => !list.some((a) => a.key === k))
    .map((k) => `Add-on "${humanizeKey(k)}" is no longer on the rate card; not charged.`);
  return { lines, warnings };
}
