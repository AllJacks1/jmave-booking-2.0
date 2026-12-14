/**
 * Availability by vehicle type + category (e.g. Sedan · Primo), not by car.
 *
 * Quotations and public requests carry only a type and category; staff assign
 * the specific car when they confirm the booking. A type is available for a
 * window when at least one active car of that type and category has no active
 * hold overlapping [start, end + turnaround buffer) — the same window a
 * confirmed booking's hold would take. Pending reservations of the same type
 * never hold a car; they are returned so staff can see the demand.
 */
import "server-only";
import { and, asc, eq, lt, ne, sql } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { bookings, vehicles } from "@/db/schema";
import { heldUntil, turnaroundBufferMinutes } from "@/lib/holds";
import { findBody, type VehicleCatalog } from "@/lib/pricing/catalog";
import type { TypeAvailability } from "./type-availability-format";

export type { TypeAvailability };

/**
 * The category a car counts under for `catalog`, or `undefined` when the card
 * cannot price it (body type unknown, or a category the body type needs is missing).
 */
export function effectiveCategory(
  v: { bodyType: string | null; category: string | null },
  catalog: VehicleCatalog,
): string | null | undefined {
  const body = v.bodyType ? findBody(catalog, v.bodyType) : undefined;
  if (!body) return undefined;
  if (body.categories.length === 0) return null;
  if (v.category && body.categories.some((c) => c.key === v.category)) return v.category;
  if (!v.category && body.baseRow) return null;
  return undefined;
}

/** True when the car is of the given type and category. */
export function vehicleMatchesType(
  v: { bodyType: string | null; category: string | null },
  want: { bodyType: string; category: string | null },
  catalog: VehicleCatalog,
): boolean {
  if (v.bodyType !== want.bodyType) return false;
  const c = effectiveCategory(v, catalog);
  return c !== undefined && c === (want.category ?? null);
}

type Window = { startAt: Date; endAt: Date };

export type FreeCar = {
  id: string;
  displayName: string;
  plate: string | null;
  bodyType: string | null;
  category: string | null;
  make: string | null;
  model: string | null;
  color: string | null;
  transmission: string | null;
  seats: number | null;
  fuelType: "gasoline" | "premium" | "diesel" | null;
  /** True when the car has no active hold overlapping the window (buffer included). */
  free: boolean;
};

/**
 * Active cars with whether each is free for the window. `excludeBookingId`
 * ignores that booking's own hold (re-assigning a confirmed booking).
 */
export async function carsWithFreedom(
  executor: DbOrTx,
  window: Window,
  opts: { bufferMinutes?: number; publicOnly?: boolean; excludeBookingId?: string | null; bodyType?: string } = {},
): Promise<FreeCar[]> {
  const buffer = opts.bufferMinutes ?? (await turnaroundBufferMinutes(executor));
  const end = heldUntil(window.endAt, buffer);
  const range = sql`tstzrange(${window.startAt.toISOString()}::timestamptz, ${end.toISOString()}::timestamptz, '[)')`;
  const excl = opts.excludeBookingId ? sql`and h.booking_id is distinct from ${opts.excludeBookingId}` : sql``;
  return executor
    .select({
      id: vehicles.id,
      displayName: vehicles.displayName,
      plate: vehicles.plate,
      bodyType: vehicles.bodyType,
      category: vehicles.category,
      make: vehicles.make,
      model: vehicles.model,
      color: vehicles.color,
      transmission: vehicles.transmission,
      seats: vehicles.seats,
      fuelType: vehicles.fuelType,
      // Written out: inside a select field drizzle renders `${vehicles.id}` unqualified, which the subquery would read as `h.id`.
      free: sql<boolean>`not exists (select 1 from vehicle_holds h where h.vehicle_id = "vehicles"."id" and h.active and h.period && ${range} ${excl})`,
    })
    .from(vehicles)
    .where(
      and(
        eq(vehicles.active, true),
        opts.publicOnly ? eq(vehicles.listedPublicly, true) : undefined,
        opts.bodyType ? eq(vehicles.bodyType, opts.bodyType) : undefined,
      ),
    )
    .orderBy(asc(vehicles.sortOrder), asc(vehicles.displayName));
}

/** Pending reservations of a type + category whose window (+ buffer) overlaps. */
async function pendingOfType(
  executor: DbOrTx,
  want: { bodyType: string; category: string | null },
  window: Window,
  buffer: number,
  excludeBookingId?: string | null,
): Promise<{ id: string; number: string }[]> {
  const end = heldUntil(window.endAt, buffer);
  return executor
    .select({ id: bookings.id, number: bookings.number })
    .from(bookings)
    .where(
      and(
        eq(bookings.status, "pending_reservation"),
        eq(bookings.bodyType, want.bodyType),
        want.category ? eq(bookings.category, want.category) : sql`${bookings.category} is null`,
        lt(bookings.startAt, end),
        sql`${bookings.endAt} + make_interval(mins => ${buffer}) > ${window.startAt.toISOString()}::timestamptz`,
        excludeBookingId ? ne(bookings.id, excludeBookingId) : undefined,
      ),
    )
    .orderBy(bookings.startAt);
}

/** How many cars of a type + category are free for the window, and pending demand on it. */
export async function checkTypeAvailability(
  executor: DbOrTx,
  want: { bodyType: string; category: string | null },
  window: Window,
  catalog: VehicleCatalog,
  opts: { excludeBookingId?: string | null } = {},
): Promise<TypeAvailability> {
  const buffer = await turnaroundBufferMinutes(executor);
  const cars = (await carsWithFreedom(executor, window, { bufferMinutes: buffer, bodyType: want.bodyType, excludeBookingId: opts.excludeBookingId })).filter(
    (c) => vehicleMatchesType(c, want, catalog),
  );
  const pending = await pendingOfType(executor, want, window, buffer, opts.excludeBookingId);
  return { total: cars.length, free: cars.filter((c) => c.free).length, pending };
}
