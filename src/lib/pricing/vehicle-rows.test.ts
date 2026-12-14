import { describe, expect, it } from "vitest";
import {
  BUILT_IN_CATALOG,
  hasRateRow,
  rateKeyFor,
  slugKey,
  vehicleCatalog,
  vehicleRowIssue,
  vehicleRowLabel,
} from "./catalog";
import { EXPECTED_RATE_CARD_V1 } from "./expected-v1";
import { rateCardDataSchema, type RateCardData } from "./rate-card";
import { priceSelfDrive } from "./self-drive";
import { priceWithDriver } from "./with-driver";
import { PricingInputError } from "./types";
import { addVehicleRow, removeVehicleRow, renameCategory, type NewVehicleRow } from "./vehicle-rows";

const card = () => structuredClone(EXPECTED_RATE_CARD_V1);

function add(data: RateCardData, row: NewVehicleRow): RateCardData {
  const r = addVehicleRow(data, row);
  if ("error" in r) throw new Error(r.error);
  return r.data;
}

const FUEL = { gasoline: 6500, premium: 7000, diesel: 6000 };

describe("vehicle catalog", () => {
  it("built-in rows keep their order and labels", () => {
    expect(BUILT_IN_CATALOG.rows.map((r) => r.key)).toEqual([
      "sedan_budgetmile",
      "sedan_primo",
      "sedan_premium",
      "mpv_budgetmile",
      "mpv_primo",
      "suv_budgetmile",
      "suv_primo",
      "compact",
      "wagon",
      "pickup",
      "van",
    ]);
    expect(vehicleRowLabel(BUILT_IN_CATALOG, "sedan", "primo")).toBe("Sedan Primo");
    expect(vehicleRowLabel(BUILT_IN_CATALOG, "coaster-bus", null)).toBe("Coaster Bus");
  });

  it("rateKeyFor matches the old rules for built-in rows", () => {
    expect(rateKeyFor("sedan", "primo")).toBe("sedan_primo");
    expect(rateKeyFor("van", "primo")).toBe("van");
    expect(() => rateKeyFor("sedan", null)).toThrow(PricingInputError);
    expect(() => rateKeyFor("coaster", null)).toThrow(PricingInputError);
  });

  it("slugKey makes keys without underscores", () => {
    expect(slugKey("Coaster Bus")).toBe("coaster-bus");
    expect(slugKey("  Hi_Ace  ")).toBe("hi-ace");
    expect(slugKey("!!!")).toBe("");
  });
});

describe("addVehicleRow / removeVehicleRow", () => {
  it("a category on a body type without categories keeps its own row as Standard", () => {
    const data = add(card(), { kind: "category", bodyType: "van", label: "Premium", copyFrom: "van" });
    expect(rateCardDataSchema.safeParse(data).success).toBe(true);
    const cat = vehicleCatalog(data);
    expect(cat.rows.filter((r) => r.bodyType === "van").map((r) => r.key)).toEqual(["van", "van_premium"]);
    expect(data.selfDrive.daily.van_premium).toEqual(data.selfDrive.daily.van);
    expect(rateKeyFor("van", null, data)).toBe("van");
    expect(rateKeyFor("van", "premium", data)).toBe("van_premium");
    expect(() => rateKeyFor("van", "luxury", data)).toThrow(/Van needs a category \(no category, Premium\)/);
  });

  it("a category on a categorised body type follows its last built-in row", () => {
    const data = add(card(), { kind: "category", bodyType: "mpv", label: "Premium", copyFrom: null });
    const keys = vehicleCatalog(data).rows.map((r) => r.key);
    expect(keys.indexOf("mpv_premium")).toBe(keys.indexOf("mpv_primo") + 1);
    // Blank prices: saving asks for every value.
    const parsed = rateCardDataSchema.safeParse(data);
    expect(parsed.success).toBe(false);
    const paths = parsed.error!.issues.map((i) => i.path.join("."));
    expect(paths).toContain("selfDrive.daily.mpv_premium.h24");
    expect(paths).toContain("withDriver.additionalHoursCar.mpv_premium.h12");
    expect(parsed.error!.issues.find((i) => i.path.join(".") === "selfDrive.daily.mpv_premium.h24")?.message).toBe("Enter a number");
  });

  it("a new body type adds a row to every vehicle table and prices both services", () => {
    const data = add(card(), { kind: "body", label: "Coaster", defaultFuel: "diesel", copyFrom: "van" });
    expect(rateCardDataSchema.safeParse(data).success).toBe(true);
    expect(data.vehicleClasses.coaster).toEqual(data.vehicleClasses.van);
    expect(data.withDriver.longTerm.coaster).toEqual(data.withDriver.longTerm.van);
    expect(data.withDriver.daily.coaster).toEqual(data.withDriver.daily.van);
    data.selfDrive.daily.coaster.h24 = 999900;

    const sd = priceSelfDrive(
      {
        bodyType: "coaster",
        category: null,
        fuelType: null,
        hoursTier: 24,
        days: 2,
        additionalHoursBlock: null,
        extensionHours: 0,
        beyondOperatingHours: false,
        otPremiumSlot: "none",
        withCdw: false,
        sevenDayDiscount: false,
        promo: "none",
        clientIsRepeat: true,
        deliveryFee: 0,
        pickupFee: 0,
        oneWayDistanceKm: 100,
        includeFuel: true,
        fuelPrices: FUEL,
        reservationFee: 0,
        deposit: 0,
      },
      data,
    );
    expect(sd.lines.find((l) => l.code === "carwash")?.remark).toBe("Coaster carwash");
    expect(sd.lines[0].amount).toBe(999900 * 2);
    expect(sd.total).toBeGreaterThan(0);

    const wd = priceWithDriver(
      {
        bodyType: "coaster",
        category: null,
        fuelType: null,
        startAt: "2027-01-05T00:00:00.000Z",
        endAt: "2027-01-05T08:00:00.000Z",
        days: 1,
        oneWayDistanceKm: 20,
        fuelPrices: FUEL,
      },
      data,
    );
    expect(wd.grandTotal).toBeGreaterThan(0);
  });

  it("refuses duplicates and empty names", () => {
    expect(addVehicleRow(card(), { kind: "body", label: "van", defaultFuel: "diesel", copyFrom: null })).toEqual({
      error: 'There is already a "van" body type.',
    });
    expect(addVehicleRow(card(), { kind: "category", bodyType: "sedan", label: "PRIMO", copyFrom: null })).toEqual({
      error: 'Sedan already has a "PRIMO" category.',
    });
    expect("error" in addVehicleRow(card(), { kind: "body", label: "  ", defaultFuel: "diesel", copyFrom: null })).toBe(true);
  });

  it("removes added rows (a body type with its categories) and never built-in ones", () => {
    let data = add(card(), { kind: "body", label: "Coaster", defaultFuel: "diesel", copyFrom: "van" });
    data = add(data, { kind: "category", bodyType: "coaster", label: "Deluxe", copyFrom: "coaster" });
    expect(vehicleCatalog(data).rows.slice(-2).map((r) => r.key)).toEqual(["coaster", "coaster_deluxe"]);

    const noCat = removeVehicleRow(data, "coaster", "deluxe");
    if ("error" in noCat) throw new Error(noCat.error);
    expect(noCat.data.selfDrive.daily.coaster_deluxe).toBeUndefined();
    expect(rateCardDataSchema.safeParse(noCat.data).success).toBe(true);

    const gone = removeVehicleRow(data, "coaster", null);
    if ("error" in gone) throw new Error(gone.error);
    expect(rateCardDataSchema.parse(gone.data)).toEqual(rateCardDataSchema.parse({ ...card(), customVehicles: { bodyTypes: [], categories: [] } }));

    expect(removeVehicleRow(card(), "van", null)).toEqual({ error: "Built-in body types cannot be removed." });
  });

  it("removes a built-in category, keeps one per body type, and adding it back restores it", () => {
    const r = removeVehicleRow(card(), "sedan", "primo");
    if ("error" in r) throw new Error(r.error);
    expect(r.data.customVehicles?.categoryEdits).toEqual([{ bodyType: "sedan", key: "primo", removed: true }]);
    expect(r.data.selfDrive.daily.sedan_primo).toBeUndefined();
    expect(r.data.withDriver.additionalHoursCar.sedan_primo).toBeUndefined();
    expect(rateCardDataSchema.safeParse(r.data).success).toBe(true);
    const cat = vehicleCatalog(r.data);
    expect(cat.rows.filter((x) => x.bodyType === "sedan").map((x) => x.key)).toEqual(["sedan_budgetmile", "sedan_premium"]);
    expect(() => rateKeyFor("sedan", "primo", r.data)).toThrow(PricingInputError);
    expect(vehicleRowIssue(cat, "sedan", "primo")).toMatchObject({ field: "category" });

    // MPV has two categories: the last one stays.
    const one = removeVehicleRow(card(), "mpv", "primo");
    if ("error" in one) throw new Error(one.error);
    expect(removeVehicleRow(one.data, "mpv", "budgetmile")).toEqual({ error: "MPV needs at least one category. Add another first." });

    const back = add(r.data, { kind: "category", bodyType: "sedan", label: "Primo", copyFrom: "sedan_premium" });
    expect(back.customVehicles?.categoryEdits).toBeUndefined();
    expect(back.customVehicles?.categories).toEqual([]);
    expect(back.selfDrive.daily.sedan_primo).toEqual(back.selfDrive.daily.sedan_premium);
    expect(vehicleCatalog(back).rows.filter((x) => x.bodyType === "sedan").map((x) => x.key)).toEqual([
      "sedan_budgetmile",
      "sedan_primo",
      "sedan_premium",
    ]);
  });

  it("renames built-in and added categories; keys and prices stay", () => {
    const r = renameCategory(card(), "sedan", "primo", "  Primo  Plus ");
    if ("error" in r) throw new Error(r.error);
    expect(r.data.customVehicles?.categoryEdits).toEqual([{ bodyType: "sedan", key: "primo", label: "Primo Plus" }]);
    expect(vehicleRowLabel(vehicleCatalog(r.data), "sedan", "primo")).toBe("Sedan Primo Plus");
    expect(r.data.selfDrive.daily.sedan_primo).toEqual(card().selfDrive.daily.sedan_primo);
    expect(rateCardDataSchema.safeParse(r.data).success).toBe(true);

    // Back to the built-in name clears the edit.
    const back = renameCategory(r.data, "sedan", "primo", "Primo");
    if ("error" in back) throw new Error(back.error);
    expect(back.data.customVehicles?.categoryEdits).toBeUndefined();

    expect(renameCategory(card(), "sedan", "primo", "premium")).toEqual({ error: 'Sedan already has a "premium" category.' });
    expect(renameCategory(card(), "sedan", "primo", " ")).toEqual({ error: "Enter a name." });

    const added = add(card(), { kind: "category", bodyType: "van", label: "Premium", copyFrom: "van" });
    const renamed = renameCategory(added, "van", "premium", "Luxury");
    if ("error" in renamed) throw new Error(renamed.error);
    expect(renamed.data.customVehicles?.categories).toEqual([{ bodyType: "van", key: "premium", label: "Luxury" }]);
  });

  it("the schema refuses edits of unknown categories and a categorised body type left with none", () => {
    const bad = { ...card(), customVehicles: { bodyTypes: [], categories: [], categoryEdits: [{ bodyType: "van", key: "primo", removed: true }] } };
    expect(rateCardDataSchema.safeParse(bad).error?.issues.map((i) => i.message)).toContain("Not a built-in category");
    const none = structuredClone(card()) as RateCardData;
    none.customVehicles = {
      bodyTypes: [],
      categories: [],
      categoryEdits: [
        { bodyType: "suv", key: "budgetmile", removed: true },
        { bodyType: "suv", key: "primo", removed: true },
      ],
    };
    for (const t of ["daily", "additionalHours"] as const) {
      delete none.selfDrive[t].suv_budgetmile;
      delete none.selfDrive[t].suv_primo;
    }
    delete none.withDriver.daily.suv_budgetmile;
    delete none.withDriver.daily.suv_primo;
    delete none.withDriver.additionalHoursCar.suv_budgetmile;
    delete none.withDriver.additionalHoursCar.suv_primo;
    expect(rateCardDataSchema.safeParse(none).error?.issues.map((i) => i.message)).toContain("SUV needs at least one category");
  });

  it("the schema refuses rows the card does not list and lists without rows", () => {
    const extra = card() as RateCardData;
    extra.selfDrive.hourlyExtension.coaster = 50000;
    expect(rateCardDataSchema.safeParse(extra).error?.issues[0]).toMatchObject({
      path: ["selfDrive", "hourlyExtension", "coaster"],
      message: "Not a vehicle row on this card",
    });
    const missing = { ...card(), customVehicles: { bodyTypes: [{ key: "coaster", label: "Coaster", defaultFuel: "diesel" as const }], categories: [] } };
    expect(rateCardDataSchema.safeParse(missing).error?.issues.map((i) => i.message)).toContain("Fill in this vehicle row");
  });

  it("vehicle checks follow the card", () => {
    const data = add(card(), { kind: "category", bodyType: "van", label: "Premium", copyFrom: "van" });
    const cat = vehicleCatalog(data);
    expect(vehicleRowIssue(cat, "van", "premium")).toBeNull();
    expect(vehicleRowIssue(BUILT_IN_CATALOG, "van", "premium")).toMatchObject({ field: "category" });
    expect(vehicleRowIssue(cat, "coaster", null)).toMatchObject({ field: "bodyType" });
    expect(hasRateRow(cat, "van", null)).toBe(true);
    expect(hasRateRow(cat, "sedan", null)).toBe(false);
  });
});
