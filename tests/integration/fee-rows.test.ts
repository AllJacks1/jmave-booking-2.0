import { hasTestDb } from "./env";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { rateCards } from "@/db/schema";
import { addAddOn, addDriverBand, EXPECTED_RATE_CARD_V1, type RateCardData } from "@/lib/pricing";
import { sdBreakdown } from "@/lib/quotes/document";
import { SD2_FORM, WD1_FORM } from "@/lib/quotes/fixtures";
import { getDocById, previewPrice, saveQuick } from "@/lib/quotes/service";
import { getActiveRateCard, reviseActiveRateCard } from "@/lib/rates/service";
import { ensureDefaultSettings } from "@/lib/settings/service";
import { makeUser, truncateAll } from "./helpers";

function ok<T>(r: { ok: true; data: T } | { ok: false; error: string; status: number }): T {
  if (!r.ok) throw new Error(`${r.status} ${r.error}`);
  return r.data;
}
function must<T>(r: T | { error: string }): T {
  if (r && typeof r === "object" && "error" in r) throw new Error(r.error);
  return r as T;
}

describe.skipIf(!hasTestDb)("Rate card fee rows and bands against the database", () => {
  beforeEach(truncateAll);
  afterAll(closeDb);

  it("fees and bands saved on the active card price ticked quotations", async () => {
    const sa = await makeUser("super_admin");
    await ensureDefaultSettings();
    const [v1] = await db.insert(rateCards).values({ version: 1, name: "v1", status: "active", data: EXPECTED_RATE_CARD_V1, source: "test" }).returning();

    let data: RateCardData = must(addAddOn(structuredClone(EXPECTED_RATE_CARD_V1), "selfDrive", "Child seat", 30000)).data;
    data = must(addAddOn(data, "withDriver", "Parking", 20000)).data;
    const band = must(addDriverBand(data, 2000));
    data = band.data;
    for (const t of ["h8", "h10", "h12", "h24"] as const) data.withDriver.driverFee[t][band.index] = 900000;

    // Blank band fees are refused before saving.
    const blank = must(addDriverBand(data, 3000)).data;
    expect(await reviseActiveRateCard(sa, { id: v1.id, name: "v2", notes: "", data: blank })).toMatchObject({ ok: false, status: 400 });

    ok(await reviseActiveRateCard(sa, { id: v1.id, name: "v2", notes: "", data }));
    const active = (await getActiveRateCard())!;
    expect(active.data.selfDrive.addOns).toEqual([{ key: "child-seat", label: "Child seat", amount: 30000 }]);
    expect(active.data.withDriver.driverFee.bandMaxKm.at(-1)).toBe(2000);

    const plain = ok(await previewPrice(sa, SD2_FORM));
    const ticked = ok(await previewPrice(sa, { ...SD2_FORM, sdAddOns: ["child-seat"] }));
    expect(ticked.result!.service === "self_drive" && ticked.result!.total - (plain.result as { total: number }).total).toBe(30000);

    const wd = ok(await previewPrice(sa, { ...WD1_FORM, oneWayDistanceKm: 1500, wdAddOns: ["parking"], sdAddOns: ["child-seat"] }));
    expect(wd.result!.lines.find((l) => l.code === "driver_fee")?.amount).toBe(900000);
    expect(wd.result!.lines.filter((l) => l.code === "add_on").map((l) => l.label)).toEqual(["Parking"]);

    const { id } = ok(await saveQuick(sa, { form: { ...SD2_FORM, sdAddOns: ["child-seat"] } }));
    const doc = (await getDocById(id))!.doc;
    expect(sdBreakdown(doc)!.find((r) => r.label === "Child seat")?.amount).toBe(30000);
  });
});
