import { hasTestDb } from "./env";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { bookings, rateCards, vehicleBlocks, vehicles } from "@/db/schema";
import { checkTypeAvailability, effectiveCategory, vehicleMatchesType } from "@/lib/bookings/type-availability";
import { calendarData } from "@/lib/calendar/service";
import { setHold } from "@/lib/holds";
import { BUILT_IN_CATALOG, EXPECTED_RATE_CARD_V1 } from "@/lib/pricing";
import { ensureDefaultSettings } from "@/lib/settings/service";
import { truncateAll } from "./helpers";

/** Invented data only. */
const window = { startAt: new Date("2026-12-20T02:00:00Z"), endAt: new Date("2026-12-22T02:00:00Z") };

describe("car type matching", () => {
  it("uses the card's categories", () => {
    expect(effectiveCategory({ bodyType: "sedan", category: "primo" }, BUILT_IN_CATALOG)).toBe("primo");
    expect(effectiveCategory({ bodyType: "compact", category: "primo" }, BUILT_IN_CATALOG)).toBeNull();
    expect(effectiveCategory({ bodyType: "sedan", category: null }, BUILT_IN_CATALOG)).toBeUndefined();
    expect(vehicleMatchesType({ bodyType: "sedan", category: "primo" }, { bodyType: "sedan", category: "primo" }, BUILT_IN_CATALOG)).toBe(true);
    expect(vehicleMatchesType({ bodyType: "sedan", category: "premium" }, { bodyType: "sedan", category: "primo" }, BUILT_IN_CATALOG)).toBe(false);
    expect(vehicleMatchesType({ bodyType: "compact", category: null }, { bodyType: "compact", category: null }, BUILT_IN_CATALOG)).toBe(true);
  });
});

describe.skipIf(!hasTestDb)("type availability against the database", () => {
  beforeEach(async () => {
    await truncateAll();
    await ensureDefaultSettings();
    await db.insert(rateCards).values({ version: 1, name: "v1", status: "active", data: EXPECTED_RATE_CARD_V1, source: "test" });
  });
  afterAll(closeDb);

  it("counts free cars of the type + category; a block takes one", async () => {
    const [a] = await db
      .insert(vehicles)
      .values([
        { displayName: "Sedan A TST 7001", plate: "TST 7001", bodyType: "sedan", category: "primo" },
        { displayName: "Sedan B TST 7002", plate: "TST 7002", bodyType: "sedan", category: "primo" },
        { displayName: "Sedan C TST 7003", plate: "TST 7003", bodyType: "sedan", category: "premium" },
        { displayName: "Sedan D TST 7004", plate: "TST 7004", bodyType: "sedan", category: "primo", active: false },
      ])
      .returning();
    const want = { bodyType: "sedan", category: "primo" };
    expect(await checkTypeAvailability(db, want, window, BUILT_IN_CATALOG)).toMatchObject({ total: 2, free: 2, pending: [] });
    const [blk] = await db.insert(vehicleBlocks).values({ vehicleId: a.id, kind: "maintenance", startAt: window.startAt, endAt: window.endAt, reason: "PMS" }).returning();
    await setHold(db, { blockId: blk.id }, { vehicleId: a.id, startAt: blk.startAt, endAt: blk.endAt, bufferMinutes: 0 });
    expect(await checkTypeAvailability(db, want, window, BUILT_IN_CATALOG)).toMatchObject({ total: 2, free: 1 });
  });

  it("pending reservations with no car show in an unassigned lane per type and count as pending demand", async () => {
    await db.insert(vehicles).values({ displayName: "Sedan A TST 7001", plate: "TST 7001", bodyType: "sedan", category: "primo" });
    await db.insert(bookings).values({ number: "QTN-2026-950", service: "self_drive", startAt: window.startAt, endAt: window.endAt, bodyType: "sedan", category: "primo", clientName: "Una Invented" });
    const data = await calendarData(window.startAt, window.endAt, { view: "week", body: "all", status: "all", service: "all" });
    const lane = data.vehicles.find((v) => v.unassigned);
    expect(lane).toMatchObject({ id: "unassigned:sedan_primo", name: "Sedan Primo" });
    expect(data.items.find((i) => i.number === "QTN-2026-950")?.vehicleId).toBe(lane!.id);
    const a = await checkTypeAvailability(db, { bodyType: "sedan", category: "primo" }, window, BUILT_IN_CATALOG);
    expect(a).toMatchObject({ total: 1, free: 1 });
    expect(a.pending.map((x) => x.number)).toEqual(["QTN-2026-950"]);
  });

  it("the calendar has no unassigned lane when every booking has a car", async () => {
    await db.insert(vehicles).values({ displayName: "Sedan A TST 7001", plate: "TST 7001", bodyType: "sedan", category: "primo" });
    const data = await calendarData(window.startAt, window.endAt, { view: "week", body: "all", status: "all", service: "all" });
    expect(data.vehicles.some((v) => v.unassigned)).toBe(false);
  });
});
