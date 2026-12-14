import { describe, expect, it } from "vitest";
import { addAddOn, addDriverBand, addOnLines, isAddedBand, removeAddOn, removeDriverBand } from "./add-ons";
import { EXPECTED_RATE_CARD_V1 } from "./expected-v1";
import { describePath } from "./paths";
import { rateCardDataSchema, type RateCardData } from "./rate-card";
import { priceSelfDrive } from "./self-drive";
import { distanceBand, priceWithDriver } from "./with-driver";

const card = () => structuredClone(EXPECTED_RATE_CARD_V1);
const FUEL = { gasoline: 6500, premium: 7000, diesel: 6000 };

function must<T>(r: T | { error: string }): T {
  if (r && typeof r === "object" && "error" in r) throw new Error(r.error);
  return r as T;
}

const SD = {
  bodyType: "compact",
  category: null,
  fuelType: null,
  hoursTier: 24 as const,
  days: 2,
  additionalHoursBlock: null,
  extensionHours: 0,
  beyondOperatingHours: false,
  otPremiumSlot: "none" as const,
  withCdw: false,
  sevenDayDiscount: false,
  promo: "none" as const,
  clientIsRepeat: true,
  deliveryFee: 0,
  pickupFee: 0,
  oneWayDistanceKm: 0,
  includeFuel: false,
  fuelPrices: FUEL,
  reservationFee: 0,
  deposit: 0,
};

const WD = {
  bodyType: "sedan",
  category: "primo",
  fuelType: null,
  startAt: "2027-01-05T00:00:00.000Z",
  endAt: "2027-01-05T08:00:00.000Z",
  days: 1,
  oneWayDistanceKm: 20,
  fuelPrices: FUEL,
};

describe("add-on fees", () => {
  it("adds, validates and removes a fee", () => {
    const data = must(addAddOn(card(), "selfDrive", " Airport  fee ", 50000)).data;
    expect(data.selfDrive.addOns).toEqual([{ key: "airport-fee", label: "Airport fee", amount: 50000 }]);
    expect(rateCardDataSchema.safeParse(data).success).toBe(true);
    expect(addAddOn(data, "selfDrive", "AIRPORT FEE", 1)).toEqual({ error: 'There is already a "AIRPORT FEE" fee.' });
    // Same name on the other service is fine.
    expect("data" in addAddOn(data, "withDriver", "Airport fee", 1)).toBe(true);
    expect(removeAddOn(data, "selfDrive", "airport-fee").selfDrive.addOns).toEqual([]);
  });

  it("a blank amount must be filled before saving", () => {
    const data = must(addAddOn(card(), "withDriver", "Toll pass", null)).data;
    const issues = rateCardDataSchema.safeParse(data).error!.issues;
    expect(issues.map((i) => i.path.join("."))).toContain("withDriver.addOns.0.amount");
    expect(describePath("withDriver.addOns[0].amount")).toBe("With Driver · Add-on fee · fee 1 · Amount");
  });

  it("ticked fees add one line each; unknown keys warn and charge nothing", () => {
    let data = must(addAddOn(card(), "selfDrive", "Airport fee", 50000)).data;
    data = must(addAddOn(data, "selfDrive", "Child seat", 30000)).data;
    expect(addOnLines(data, "selfDrive", ["child-seat", "gone"])).toEqual({
      lines: [{ code: "add_on", label: "Child seat", remark: "Per booking", amount: 30000 }],
      warnings: ['Add-on "Gone" is no longer on the rate card; not charged.'],
    });

    const without = priceSelfDrive(SD, data);
    const withFees = priceSelfDrive({ ...SD, addOns: ["airport-fee", "child-seat"] }, data);
    expect(withFees.total - without.total).toBe(80000);
    expect(withFees.lines.filter((l) => l.code === "add_on").map((l) => l.label)).toEqual(["Airport fee", "Child seat"]);
  });

  it("With Driver fees are added before rounding, so the total stays on the ₱100 step", () => {
    const data = must(addAddOn(card(), "withDriver", "Parking", 12345)).data;
    const without = priceWithDriver(WD, data);
    const withFee = priceWithDriver({ ...WD, addOns: ["parking"] }, data);
    expect(withFee.lines.find((l) => l.code === "add_on")?.amount).toBe(12345);
    const rounded = (r: typeof withFee) => r.lines.filter((l) => l.code !== "service_fee").reduce((s, l) => s + l.amount, 0);
    expect(rounded(withFee) % data.withDriver.roundingStep).toBe(0);
    expect(withFee.total).toBeGreaterThan(without.total);
    // Self-Drive keys do nothing on With Driver.
    expect(priceWithDriver({ ...WD, addOns: [] }, data).total).toBe(without.total);
  });
});

describe("driver-fee distance bands", () => {
  function withBand(data: RateCardData, km: number, fee: number) {
    const r = must(addDriverBand(data, km));
    for (const t of ["h8", "h10", "h12", "h24"] as const) r.data.withDriver.driverFee[t][r.index] = fee;
    return r;
  }

  it("inserts a band in km order and prices with it", () => {
    const base = card();
    const last = base.withDriver.driverFee.bandMaxKm.at(-1)!;
    const { data, index } = withBand(base, last + 100, 999900);
    expect(index).toBe(8);
    expect(rateCardDataSchema.safeParse(data).success).toBe(true);
    expect(data.withDriver.driverFee.addedBands).toEqual([false, false, false, false, false, false, false, false, true]);
    expect(distanceBand(data, last + 50)).toBe(8);
    const r = priceWithDriver({ ...WD, oneWayDistanceKm: last + 50 }, data);
    expect(r.lines.find((l) => l.code === "driver_fee")?.amount).toBe(999900);

    const mid = must(addDriverBand(base, base.withDriver.driverFee.bandMaxKm[0] + 1));
    expect(mid.index).toBe(1);
    expect(mid.data.withDriver.driverFee.h8[1]).toBeNull();
    expect(rateCardDataSchema.safeParse(mid.data).success).toBe(false);
  });

  it("refuses duplicates, removes only added bands", () => {
    const base = card();
    expect(addDriverBand(base, base.withDriver.driverFee.bandMaxKm[2])).toMatchObject({ error: expect.stringContaining("already a band") });
    expect(addDriverBand(base, 0)).toMatchObject({ error: expect.any(String) });
    expect(removeDriverBand(base, 0)).toEqual({ error: "Only bands added here can be removed." });

    const { data, index } = withBand(base, 999, 100000);
    expect(isAddedBand(data, index)).toBe(true);
    const back = must(removeDriverBand(data, index)).data;
    expect(back.withDriver.driverFee).toEqual(base.withDriver.driverFee);
  });

  it("the schema checks every fee row against the band count", () => {
    const bad = card();
    bad.withDriver.driverFee.h10.pop();
    expect(rateCardDataSchema.safeParse(bad).error?.issues[0]).toMatchObject({ path: ["withDriver", "driverFee", "h10"], message: "Needs 8 bands" });
  });
});
