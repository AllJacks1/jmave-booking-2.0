import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { db, type DbOrTx } from "@/db/client";
import { vehicles, type VehicleRow } from "@/db/schema";
import { ActionError, defineAction } from "@/lib/actions";
import { withAudit } from "@/lib/audit";
import { vehicleRowIssue } from "@/lib/pricing/catalog";
import { activeCatalog } from "@/lib/rates/service";
import { deleteVehicleSchema, updateVehicleSchema, vehicleSchema } from "./schema";

export async function listVehicles(): Promise<VehicleRow[]> {
  return db.select().from(vehicles).orderBy(asc(vehicles.sortOrder), asc(vehicles.displayName));
}

/** Postgres SQLSTATE from the error or any error in its `cause` chain (drizzle wraps driver errors). */
function pgCode(err: unknown): string | undefined {
  for (let e = err as { code?: unknown; cause?: unknown } | undefined, i = 0; e && i < 5; e = e.cause as typeof e, i++) {
    if (typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code)) return e.code;
  }
  return undefined;
}

function isUniqueViolation(err: unknown): boolean {
  return pgCode(err) === "23505";
}

function isForeignKeyViolation(err: unknown): boolean {
  // 23503 foreign_key_violation (NO ACTION), 23001 restrict_violation (ON DELETE RESTRICT)
  const code = pgCode(err);
  return code === "23503" || code === "23001";
}

/**
 * The body type and category must be rows of the active rate card. The shared
 * lock waits for a rate-card change in progress (it takes the same lock exclusively).
 */
async function checkVehicleRow(tx: DbOrTx, v: { bodyType: string | null; category: string | null }, prefix = "") {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('rate_cards'))`);
  const issue = vehicleRowIssue(await activeCatalog(tx), v.bodyType, v.category);
  if (issue) throw new ActionError(400, issue.message, { [prefix + issue.field]: [issue.message] });
}

export const createVehicle = defineAction({
  permission: "fleet.edit",
  input: vehicleSchema,
  handler: async (actor, input) => {
    try {
      return await db.transaction(async (tx) => {
        await checkVehicleRow(tx, input);
        const [row] = await tx.insert(vehicles).values(input).returning();
        await withAudit(actor, "vehicle.create", "vehicle", row.id, null, input, tx);
        return { id: row.id };
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ActionError(409, "Another vehicle has this plate.", { plate: ["Already used"] });
      throw err;
    }
  },
});

export const updateVehicle = defineAction({
  permission: "fleet.edit",
  input: updateVehicleSchema,
  handler: async (actor, { id, vehicle }) => {
    try {
      return await db.transaction(async (tx) => {
        const [before] = await tx.select().from(vehicles).where(eq(vehicles.id, id)).for("update");
        if (!before) throw new ActionError(404, "Vehicle not found.");
        await checkVehicleRow(tx, vehicle, "vehicle.");
        const [after] = await tx.update(vehicles).set(vehicle).where(eq(vehicles.id, id)).returning();
        await withAudit(actor, "vehicle.update", "vehicle", id, before, after, tx);
        return { id };
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ActionError(409, "Another vehicle has this plate.", { "vehicle.plate": ["Already used"] });
      throw err;
    }
  },
});

/**
 * Hard delete, Super Admin only (`records.hard_delete`). Bookings, blocks, holds
 * and movement events keep the vehicle (FK restrict), so a vehicle with any of
 * those is refused with 409: set it inactive instead. Quotations and inquiries
 * that named the vehicle lose the link (FK set null).
 */
export const deleteVehicle = defineAction({
  permission: "records.hard_delete",
  input: deleteVehicleSchema,
  handler: async (actor, { id }) => {
    try {
      return await db.transaction(async (tx) => {
        const [before] = await tx.select().from(vehicles).where(eq(vehicles.id, id)).for("update");
        if (!before) throw new ActionError(404, "Vehicle not found.");
        await tx.delete(vehicles).where(eq(vehicles.id, id));
        await withAudit(actor, "vehicle.delete", "vehicle", id, before, null, tx);
        return { id };
      });
    } catch (err) {
      if (isForeignKeyViolation(err)) {
        throw new ActionError(409, "This vehicle has bookings, blocks or movement history. Set it inactive instead.");
      }
      throw err;
    }
  },
});
