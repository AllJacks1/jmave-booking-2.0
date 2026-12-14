import { describe, expect, it } from "vitest";
import { manilaToUtc } from "@/lib/time";
import { EXPECTED_RATE_CARD_V1 } from "./expected-v1";
import {
  addHourTier,
  blockTiersOf,
  hourTiersOf,
  removeHourTier,
  tierCovering,
  upgradeHourTiers,
  type TierService,
} from "./hour-tiers";
import { addDriverBand } from "./add-ons";
import { driverFeeRow, rateCardDataSchema, type RateCardData } from "./rate-card";
import { selfDriveSchedule } from "./schedule";
import { priceSelfDrive } from "./self-drive";
import { PricingInputError } from "./types";
import { addVehicleRow } from "./vehicle-rows";
import { priceWithDriver } from "./with-driver";

const P = (pesos: number) => Math.round(pesos * 100);
const FUEL = { gasoline: P(89), premium: P(99), diesel: P(98) };
const card = (): RateCardData => rateCardDataSchema.parse(structuredClone(EXPECTED_RATE_CARD_V1));

function addTier(data: RateCardData, service: TierService, hours: number): RateCardData {
  const r = addHourTier(data, service, hours);
  if ("error" in r) throw new Error(r.error);
  return r.data;
}

/** Fill every blank price of `hours` with `amount` (what the editor's inputs do). */
function fill(data: RateCardData, service: TierService, hours: number, amount: number): RateCardData {
  const next = structuredClone(data);
  const key = `h${hours}`;
  const tables = service === "selfDrive" ? [next.selfDrive.daily, next.selfDrive.additionalHours] : [next.withDriver.daily, next.withDriver.additionalHoursCar];
  for (const t of tables) for (const row of Object.values(t)) if (key in row) row[key] = amount;
  if (service === "withDriver") (next.withDriver.driverFee as Record<string, unknown>)[key] = next.withDriver.driverFee.bandMaxKm.map(() => amount);
  return next;
}

describe("hour tiers", () => {
  it("cards without tiers use the old fixed tiers", () => {
    expect(hourTiersOf(card(), "selfDrive")).toEqual([8, 12, 24]);
    expect(hourTiersOf(card(), "withDriver")).toEqual([8, 10, 12, 24]);
    expect(blockTiersOf(card(), "withDriver")).toEqual([8, 10, 12]);
    expect(tierCovering([8, 12, 24], 8 * 60 + 1)).toBe(12);
    expect(tierCovering([8, 12], 13 * 60)).toBeUndefined();
  });

  it("old With Driver cards get a 10h car block at the 12h price", () => {
    const raw = structuredClone(EXPECTED_RATE_CARD_V1) as unknown as { withDriver: { additionalHoursCar: Record<string, Record<string, number>> } };
    for (const row of Object.values(raw.withDriver.additionalHoursCar)) delete row.h10;
    const parsed = rateCardDataSchema.parse(raw);
    expect(parsed.withDriver.additionalHoursCar.sedan_primo.h10).toBe(parsed.withDriver.additionalHoursCar.sedan_primo.h12);
    // A card that lists its tiers is left alone.
    const listed = { ...raw, withDriver: { ...raw.withDriver, hourTiers: [8, 10, 12, 24] } };
    expect(upgradeHourTiers(listed)).toBe(listed);
  });

  it("adds a tier with blank prices in every row, sorted; saving asks for them", () => {
    const data = addTier(card(), "selfDrive", 6);
    expect(data.selfDrive.hourTiers).toEqual([6, 8, 12, 24]);
    expect(data.selfDrive.daily.compact.h6).toBeNull();
    expect(data.selfDrive.additionalHours.sedan_primo.h6).toBeNull();
    const parsed = rateCardDataSchema.safeParse(data);
    expect(parsed.success).toBe(false);
    expect(parsed.error!.issues.map((i) => i.path.join("."))).toContain("selfDrive.daily.compact.h6");
    expect(rateCardDataSchema.safeParse(fill(data, "selfDrive", 6, P(900))).success).toBe(true);

    const wd = addTier(card(), "withDriver", 4);
    expect(driverFeeRow(wd, 4)).toEqual(wd.withDriver.driverFee.bandMaxKm.map(() => null));
    expect(rateCardDataSchema.safeParse(fill(wd, "withDriver", 4, P(500))).success).toBe(true);
  });

  it("refuses bad tiers", () => {
    expect(addHourTier(card(), "selfDrive", 12)).toEqual({ error: "There is already a 12h tier." });
    expect(addHourTier(card(), "selfDrive", 24)).toEqual({ error: "Enter whole hours from 1 to 23." });
    expect(addHourTier(card(), "selfDrive", 5.5)).toEqual({ error: "Enter whole hours from 1 to 23." });
    expect(removeHourTier(card(), "selfDrive", 24)).toMatchObject({ error: expect.stringContaining("24h stays") });
    expect(removeHourTier(card(), "selfDrive", 6)).toEqual({ error: "There is no 6h tier." });
    const bad = { ...card(), selfDrive: { ...card().selfDrive, hourTiers: [12, 8] } };
    expect(rateCardDataSchema.safeParse(bad).error?.issues.map((i) => i.message)).toContain("Hour tiers must go up, each once");
  });

  it("removes a tier and its prices everywhere", () => {
    const r = removeHourTier(card(), "withDriver", 10);
    if ("error" in r) throw new Error(r.error);
    expect(r.data.withDriver.hourTiers).toEqual([8, 12, 24]);
    expect(r.data.withDriver.daily.sedan_primo.h10).toBeUndefined();
    expect(r.data.withDriver.additionalHoursCar.sedan_primo.h10).toBeUndefined();
    expect(driverFeeRow(r.data, 10)).toEqual([]);
    expect(rateCardDataSchema.safeParse(r.data).success).toBe(true);
    // A stray price for a tier the card does not list is refused.
    const stray = structuredClone(r.data);
    stray.withDriver.daily.sedan_primo.h10 = P(1);
    expect(rateCardDataSchema.safeParse(stray).error?.issues[0]).toMatchObject({
      path: ["withDriver", "daily", "sedan_primo", "h10"],
      message: "Not an hour tier on this card",
    });
  });

  it("new vehicle rows and distance bands follow the card's tiers", () => {
    const data = addTier(card(), "withDriver", 4);
    const row = addVehicleRow(data, { kind: "category", bodyType: "van", label: "Premium", copyFrom: null });
    if ("error" in row) throw new Error(row.error);
    expect(Object.keys(row.data.withDriver.daily.van_premium).sort()).toEqual(["h10", "h12", "h24", "h4", "h8"]);
    expect(Object.keys(row.data.withDriver.additionalHoursCar.van_premium).sort()).toEqual(["h10", "h12", "h4", "h8"]);
    const band = addDriverBand(data, 300);
    if ("error" in band) throw new Error(band.error);
    expect(driverFeeRow(band.data, 4)).toHaveLength(band.data.withDriver.driverFee.bandMaxKm.length);
  });
});

describe("pricing with added tiers", () => {
  it("Self-Drive prices a 6h tier and a 6h additional-hours block", () => {
    const data = fill(addTier(card(), "selfDrive", 6), "selfDrive", 6, P(900));
    const base = {
      bodyType: "compact",
      fuelType: null,
      days: 1,
      fuelPrices: FUEL,
      includeFuel: false,
    } as const;
    const six = priceSelfDrive({ ...base, hoursTier: 6 }, data);
    expect(six.lines[0]).toMatchObject({ code: "rental", amount: P(900) });
    const block = priceSelfDrive({ ...base, hoursTier: 24, additionalHoursBlock: 6 }, data);
    expect(block.lines.find((l) => l.code === "additional_hours")).toMatchObject({ amount: P(900), label: "Additional hours (6h)" });
    expect(() => priceSelfDrive({ ...base, hoursTier: 6 }, card())).toThrow(PricingInputError);
    expect(() => priceSelfDrive({ ...base, hoursTier: 24, additionalHoursBlock: 6 }, card())).toThrow(/no 6h additional-hours block/);
  });

  it("the schedule picks the card's tiers and blocks", () => {
    const at = (d: string, t: string) => manilaToUtc(d, t);
    const tiers = [6, 8, 12, 24];
    expect(selfDriveSchedule(at("2026-11-22", "08:00"), at("2026-11-22", "13:00"), tiers)).toMatchObject({ hoursTier: 6 });
    expect(selfDriveSchedule(at("2026-11-22", "08:00"), at("2026-11-23", "13:00"), tiers)).toMatchObject({ days: 1, additionalHoursBlock: 6 });
    // No blocks at all: any remainder is one more day.
    expect(selfDriveSchedule(at("2026-11-22", "08:00"), at("2026-11-23", "09:00"), [24])).toMatchObject({ days: 2, hoursTier: 24, additionalHoursBlock: null });
    expect(selfDriveSchedule(at("2026-11-22", "08:00"), at("2026-11-22", "09:00"), [24])).toMatchObject({ days: 1, hoursTier: 24 });
  });

  it("With Driver picks the smallest card tier for the contract hours, with its driver fee", () => {
    const data = fill(addTier(card(), "withDriver", 4), "withDriver", 4, P(700));
    const r = priceWithDriver(
      {
        bodyType: "compact",
        startAt: "2026-12-01T08:00:00+08:00",
        endAt: "2026-12-01T11:30:00+08:00",
        days: 1,
        fuelPrices: FUEL,
        event: "regular",
        additionalHoursBlock: 4,
      },
      data,
    );
    expect(r.hoursTier).toBe(4);
    const amounts = Object.fromEntries(r.lines.map((l) => [l.code, l.amount]));
    expect(amounts.rental).toBe(P(700));
    expect(amounts.driver_fee).toBe(P(700));
    expect(amounts.additional_hours).toBe(P(700));
    expect(amounts.additional_hours_driver).toBe(P(700));

    const without = removeHourTier(card(), "withDriver", 10);
    if ("error" in without) throw new Error(without.error);
    const tenHours = priceWithDriver(
      { bodyType: "compact", startAt: "2026-12-01T08:00:00+08:00", endAt: "2026-12-01T18:00:00+08:00", days: 1, fuelPrices: FUEL },
      without.data,
    );
    expect(tenHours.hoursTier).toBe(12);
  });
});
