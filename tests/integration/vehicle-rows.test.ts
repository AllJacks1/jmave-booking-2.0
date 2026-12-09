import { hasTestDb } from "./env";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { auditLog, rateCards, vehicles } from "@/db/schema";
import { createVehicle, deleteVehicle, updateVehicle } from "@/lib/fleet/service";
import { addVehicleRow, EXPECTED_RATE_CARD_V1, removeVehicleRow, type NewVehicleRow, type RateCardData } from "@/lib/pricing";
import { SD2_FORM } from "@/lib/quotes/fixtures";
import { getDocById, previewPrice, saveQuick } from "@/lib/quotes/service";
import { activateRateCard, activeCatalog, getActiveRateCard, reviseActiveRateCard, vehicleRowUsage } from "@/lib/rates/service";
import { ensureDefaultSettings } from "@/lib/settings/service";
import { makeUser, truncateAll } from "./helpers";

type Actor = Awaited<ReturnType<typeof makeUser>>;

function ok<T>(r: { ok: true; data: T } | { ok: false; error: string; status: number }): T {
  if (!r.ok) throw new Error(`${r.status} ${r.error}`);
  return r.data;
}

function add(data: RateCardData, row: NewVehicleRow): RateCardData {
  const r = addVehicleRow(data, row);
  if ("error" in r) throw new Error(r.error);
  return r.data;
}

/** v1 active, then v2 active with Coaster (copy of Van) and Van Premium (copy of Van). */
async function seedWithRows(sa: Actor) {
  await ensureDefaultSettings();
  const [v1] = await db.insert(rateCards).values({ version: 1, name: "v1", status: "active", data: EXPECTED_RATE_CARD_V1, source: "test" }).returning();
  let data = add(structuredClone(EXPECTED_RATE_CARD_V1), { kind: "body", label: "Coaster", defaultFuel: "diesel", copyFrom: "van" });
  data = add(data, { kind: "category", bodyType: "van", label: "Premium", copyFrom: "van" });
  data.selfDrive.daily.coaster.h24 = 750000;
  const v2 = ok(await reviseActiveRateCard(sa, { id: v1.id, name: "v2", notes: "", data }));
  return { v1, v2 };
}

describe.skipIf(!hasTestDb)("Rate card vehicle rows against the database", () => {
  beforeEach(truncateAll);
  afterAll(closeDb);

  it("saving the active card with added rows makes them usable for fleet and quotations", async () => {
    const sa = await makeUser("super_admin");
    const { v2 } = await seedWithRows(sa);
    expect(v2.version).toBe(2);
    const catalog = await activeCatalog();
    expect(catalog.rows.map((r) => r.key)).toEqual(expect.arrayContaining(["coaster", "van_premium"]));
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.action, "rate_card.revise_active"));
    expect(JSON.stringify(audit.after)).toContain("customVehicles.bodyTypes[0].label");

    // Fleet accepts rows of the active card only.
    const coach = ok(await createVehicle(sa, { displayName: "Coach One", plate: "TST 7001", bodyType: "coaster" }));
    ok(await createVehicle(sa, { displayName: "Van Lux", plate: "TST 7002", bodyType: "van", category: "premium" }));
    expect(await createVehicle(sa, { displayName: "Bus", bodyType: "bus" })).toMatchObject({
      ok: false,
      status: 400,
      fieldErrors: { bodyType: ["The active rate card has no such body type"] },
    });
    expect(await updateVehicle(sa, { id: coach.id, vehicle: { displayName: "Coach One", bodyType: "sedan", category: "luxury" } })).toMatchObject({
      ok: false,
      status: 400,
      fieldErrors: { "vehicle.category": ["This body type has no such category"] },
    });
    expect(await vehicleRowUsage()).toEqual({ bodies: { coaster: 1, van: 1 }, rows: { coaster: 1, van_premium: 1 } });

    // Quotations price with the added body type and print its label.
    const preview = ok(await previewPrice(sa, { ...SD2_FORM, bodyType: "coaster", vehicleId: coach.id }));
    expect(preview.error).toBeNull();
    expect(preview.result?.lines[0].amount).toBe(750000);
    expect(preview.vehicleLabel).toBe("Coach One (Coaster)");
    const { id } = ok(await saveQuick(sa, { form: { ...SD2_FORM, bodyType: "van", category: "premium" } }));
    const doc = (await getDocById(id))!.doc;
    expect(doc.vehicleLabel).toBe("Van Premium");
    expect(doc.categoryLabel).toBe("Premium");
  });

  it("a card that drops a row a vehicle uses cannot become active", async () => {
    const sa = await makeUser("super_admin");
    const { v1 } = await seedWithRows(sa);
    const used = ok(await createVehicle(sa, { displayName: "Coach One", bodyType: "coaster" }));

    const active = (await getActiveRateCard())!;
    const r = removeVehicleRow(active.data, "coaster", null);
    if ("error" in r) throw new Error(r.error);
    expect(await reviseActiveRateCard(sa, { id: active.id, name: active.name, notes: "", data: r.data })).toMatchObject({
      ok: false,
      status: 409,
      error: expect.stringContaining("Coach One"),
    });
    // The archived v1 has no Coaster row either.
    expect(await activateRateCard(sa, { id: v1.id })).toMatchObject({ ok: false, status: 409 });

    // A row nobody uses can go.
    const noVan = removeVehicleRow(active.data, "van", "premium");
    if ("error" in noVan) throw new Error(noVan.error);
    const v3 = ok(await reviseActiveRateCard(sa, { id: active.id, name: active.name, notes: "", data: noVan.data }));
    expect((await activeCatalog()).rows.some((row) => row.key === "van_premium")).toBe(false);

    // Once the vehicle is gone, the Coaster row can be removed too.
    ok(await deleteVehicle(sa, { id: used.id }));
    const v3card = (await getActiveRateCard())!;
    expect(v3card.id).toBe(v3.id);
    const noCoach = removeVehicleRow(v3card.data, "coaster", null);
    if ("error" in noCoach) throw new Error(noCoach.error);
    ok(await reviseActiveRateCard(sa, { id: v3card.id, name: v3card.name, notes: "", data: noCoach.data }));
    expect((await activeCatalog()).bodies.some((b) => b.key === "coaster")).toBe(false);
    expect(await db.select().from(vehicles)).toHaveLength(0);
  });

  it("Admin cannot add rows (rate cards stay Super Admin only)", async () => {
    const sa = await makeUser("super_admin");
    const admin = await makeUser("admin");
    await seedWithRows(sa);
    const active = (await getActiveRateCard())!;
    const data = add(active.data, { kind: "body", label: "Limo", defaultFuel: "premium", copyFrom: "sedan_premium" });
    expect(await reviseActiveRateCard(admin, { id: active.id, name: active.name, notes: "", data })).toMatchObject({ ok: false, status: 403 });
  });
});
