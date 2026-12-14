/**
 * Rental schedule from dates (Phase 1c quotation forms). Pure.
 *
 * Self-Drive: release → return gives days, hours tier and an extra
 * additional-hours block (the card's tiers), plus the OT premium slot (PLAN Q10). Staff can override all of it.
 * With Driver: the first day's window gives contract hours (pricing.md §3.1).
 */
import { addDaysToKey, manilaParts, manilaToUtc, type DateKey } from "@/lib/time";
import { DEFAULT_HOUR_TIERS, FULL_DAY_HOURS, tierCovering } from "./hour-tiers";
import type { OtSlot } from "./inputs";
import { PricingInputError } from "./types";

const MINUTE_MS = 60_000;
const DAY_MIN = 24 * 60;

export type SelfDriveSchedule = {
  minutes: number;
  days: number;
  /** One of the card's Self-Drive hour tiers. */
  hoursTier: number;
  /** One of the card's tiers under 24h, or none. */
  additionalHoursBlock: number | null;
};

/**
 * Up to 24 h: one day on the smallest tier that covers it.
 * Longer: whole 24 h days; a remainder becomes the smallest tier under 24h
 * that covers it (an additional-hours block), a longer remainder one more day.
 * `tiers`: the card's Self-Drive hour tiers (`hourTiersOf`); default 8, 12, 24.
 */
export function selfDriveSchedule(
  start: Date,
  end: Date,
  tiers: readonly number[] = DEFAULT_HOUR_TIERS.selfDrive,
): SelfDriveSchedule {
  const minutes = Math.round((end.getTime() - start.getTime()) / MINUTE_MS);
  if (minutes <= 0) throw new PricingInputError("Return must be after release.");
  if (minutes <= DAY_MIN) {
    return { minutes, days: 1, hoursTier: tierCovering(tiers, minutes) ?? FULL_DAY_HOURS, additionalHoursBlock: null };
  }
  let days = Math.floor(minutes / DAY_MIN);
  const rest = minutes - days * DAY_MIN;
  let additionalHoursBlock: number | null = null;
  if (rest > 0) {
    additionalHoursBlock = tierCovering(tiers.filter((h) => h < FULL_DAY_HOURS), rest) ?? null;
    if (additionalHoursBlock === null) days += 1;
  }
  return { minutes, days, hoursTier: FULL_DAY_HOURS, additionalHoursBlock };
}

/** Manila minute of day → OT slot: 19:01–01:00 evening, 01:01–06:00 overnight. */
export function otSlotAt(d: Date): OtSlot {
  const p = manilaParts(d);
  const m = p.hour * 60 + p.minute;
  if (m >= 19 * 60 + 1 || m <= 60) return "evening";
  if (m >= 61 && m <= 6 * 60) return "overnight";
  return "none";
}

/** OT premium is charged once: the release slot, else the return slot (PLAN Q10). */
export function otSlotFor(start: Date, end: Date): OtSlot {
  const release = otSlotAt(start);
  return release !== "none" ? release : otSlotAt(end);
}

export type WithDriverWindow = {
  /** First day's contract window. */
  startAt: Date;
  firstDayEndAt: Date;
  contractMinutes: number;
  /** End of the last day's window (start + days − 1 days + window). */
  endAt: Date;
};

/**
 * With Driver first-day window: the end time is on the start date, or the
 * next day when it is not after the start time (e.g. 21:00 → 06:00).
 */
export function withDriverWindow(startDate: DateKey, startTime: string, endTime: string, days: number): WithDriverWindow {
  const startAt = manilaToUtc(startDate, startTime);
  const endDate = endTime > startTime ? startDate : addDaysToKey(startDate, 1);
  const firstDayEndAt = manilaToUtc(endDate, endTime);
  const contractMinutes = Math.round((firstDayEndAt.getTime() - startAt.getTime()) / MINUTE_MS);
  const extraDays = Math.max(0, Math.floor(days) - 1);
  const endAt = new Date(firstDayEndAt.getTime() + extraDays * DAY_MIN * MINUTE_MS);
  return { startAt, firstDayEndAt, contractMinutes, endAt };
}
