/**
 * Fleet calendar data: one query each for vehicles, bookings and blocks in
 * the visible range (fast for 20 vehicles × 31 days).
 */
import "server-only";
import { and, asc, eq, gt, inArray, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { bookings, clients, vehicleBlocks, vehicles } from "@/db/schema";
import type { BlockKind, BookingStatus } from "@/lib/bookings/constants";
import { bookingLabel, movementCodes } from "@/lib/bookings/format";
import { bodyOrder, bodyTypeLabel, ROW_KEY_RE, rowKeyOf, vehicleRowLabel } from "@/lib/pricing/catalog";
import type { BodyType, Service } from "@/lib/pricing/types";
import { activeCatalog } from "@/lib/rates/service";

export const CALENDAR_STATUSES = ["pending_reservation", "confirmed", "released", "returned", "closed"] as const;
export const CALENDAR_STATUS_FILTERS = ["all", ...CALENDAR_STATUSES, "block"] as const;
export type CalendarStatusFilter = (typeof CALENDAR_STATUS_FILTERS)[number];

export const calendarFilterSchema = z.object({
  view: z.enum(["week", "month"]).catch("week"),
  date: z.string().optional().catch(undefined),
  /** "all" or a body type key (built-in or added on the active rate card). */
  body: z.union([z.literal("all"), z.string().max(40).regex(ROW_KEY_RE)]).catch("all"),
  status: z.enum(CALENDAR_STATUS_FILTERS).catch("all"),
  service: z.enum(["all", "self_drive", "with_driver"]).catch("all"),
});
export type CalendarFilters = z.output<typeof calendarFilterSchema>;

export type CalendarVehicle = {
  id: string;
  name: string;
  plate: string | null;
  bodyType: BodyType | null;
  bodyLabel: string | null;
  /** A lane of pending reservations with no car yet, one per type + category (`id` is not a vehicle id). */
  unassigned?: boolean;
};

const UNASSIGNED_PREFIX = "unassigned:";

export type CalendarItem = {
  id: string;
  kind: "booking" | "block";
  vehicleId: string;
  /** ISO instants. */
  start: string;
  end: string;
  status: BookingStatus | "block";
  label: string;
  number: string | null;
  clientName: string | null;
  service: Service | null;
  blockKind: BlockKind | null;
  reason: string | null;
};

export async function calendarData(from: Date, to: Date, f: CalendarFilters) {
  const vehicleRows = await db
    .select({ id: vehicles.id, name: vehicles.displayName, plate: vehicles.plate, bodyType: vehicles.bodyType, sortOrder: vehicles.sortOrder })
    .from(vehicles)
    .where(and(eq(vehicles.active, true), f.body === "all" ? undefined : eq(vehicles.bodyType, f.body)));
  const catalog = await activeCatalog();
  const order = (b: BodyType | null) => bodyOrder(catalog, b);
  vehicleRows.sort((a, b) => order(a.bodyType) - order(b.bodyType) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const ids = vehicleRows.map((v) => v.id);

  const wantBookings = f.status !== "block";
  const wantBlocks = f.status === "all" || f.status === "block";
  const statuses = f.status === "all" || f.status === "block" ? [...CALENDAR_STATUSES] : [f.status];

  const bookingColumns = {
    id: bookings.id,
    vehicleId: bookings.vehicleId,
    bodyType: bookings.bodyType,
    category: bookings.category,
    number: bookings.number,
    status: bookings.status,
    service: bookings.service,
    startAt: bookings.startAt,
    endAt: bookings.endAt,
    deliveryAddress: bookings.deliveryAddress,
    pickupAddress: bookings.pickupAddress,
    clientName: clients.fullName,
    bookedName: bookings.clientName,
  };
  const [bookingRows, blockRows, unassignedRows] = await Promise.all([
    wantBookings && ids.length
      ? db
          .select(bookingColumns)
          .from(bookings)
          .leftJoin(clients, eq(clients.id, bookings.clientId))
          .where(
            and(
              inArray(bookings.vehicleId, ids),
              inArray(bookings.status, statuses),
              lt(bookings.startAt, to),
              gt(bookings.endAt, from),
              f.service === "all" ? undefined : eq(bookings.service, f.service),
            ),
          )
          .orderBy(asc(bookings.startAt))
      : [],
    wantBlocks && ids.length
      ? db
          .select()
          .from(vehicleBlocks)
          .where(and(inArray(vehicleBlocks.vehicleId, ids), isNull(vehicleBlocks.cancelledAt), lt(vehicleBlocks.startAt, to), gt(vehicleBlocks.endAt, from)))
      : [],
    // Pending reservations with no car yet: the car is assigned at confirm.
    f.status === "all" || f.status === "pending_reservation"
      ? db
          .select(bookingColumns)
          .from(bookings)
          .leftJoin(clients, eq(clients.id, bookings.clientId))
          .where(
            and(
              isNull(bookings.vehicleId),
              eq(bookings.status, "pending_reservation"),
              lt(bookings.startAt, to),
              gt(bookings.endAt, from),
              f.body === "all" ? undefined : eq(bookings.bodyType, f.body),
              f.service === "all" ? undefined : eq(bookings.service, f.service),
            ),
          )
          .orderBy(asc(bookings.startAt))
      : [],
  ]);

  // One lane per booked type + category, above the cars.
  const laneOf = (b: { bodyType: string | null; category: string | null }) => `${UNASSIGNED_PREFIX}${b.bodyType ? rowKeyOf(b.bodyType, b.category) : "none"}`;
  const lanes = new Map<string, { row: CalendarVehicle; order: number }>();
  for (const b of unassignedRows) {
    const id = laneOf(b);
    if (lanes.has(id)) continue;
    lanes.set(id, {
      row: { id, name: b.bodyType ? vehicleRowLabel(catalog, b.bodyType, b.category) : "Type not set", plate: null, bodyType: null, bodyLabel: "Unassigned", unassigned: true },
      order: order(b.bodyType),
    });
  }
  const laneRows = [...lanes.values()].sort((a, b) => a.order - b.order || a.row.name.localeCompare(b.row.name)).map((l) => l.row);

  const items: CalendarItem[] = [
    ...[...bookingRows, ...unassignedRows].map((b) => {
      const clientName = b.clientName ?? b.bookedName;
      return {
        id: b.id,
        kind: "booking" as const,
        vehicleId: b.vehicleId ?? laneOf(b),
        start: b.startAt.toISOString(),
        end: b.endAt.toISOString(),
        status: b.status,
        label: `${b.number} · ${bookingLabel(movementCodes(b), clientName)}`,
        number: b.number,
        clientName,
        service: b.service,
        blockKind: null,
        reason: null,
      };
    }),
    ...blockRows.map((b) => ({
      id: b.id,
      kind: "block" as const,
      vehicleId: b.vehicleId,
      start: b.startAt.toISOString(),
      end: b.endAt.toISOString(),
      status: "block" as const,
      label: `Blocked · ${b.reason}`,
      number: null,
      clientName: null,
      service: null,
      blockKind: b.kind,
      reason: b.reason,
    })),
  ];
  return {
    vehicles: [...laneRows, ...vehicleRows.map(({ id, name, plate, bodyType }): CalendarVehicle => ({ id, name, plate, bodyType, bodyLabel: bodyType ? bodyTypeLabel(catalog, bodyType) : null }))],
    items,
  };
}
