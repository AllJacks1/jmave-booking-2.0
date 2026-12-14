/**
 * Display of type + category availability. Pure: safe in client components.
 */

export type TypeAvailability = {
  /** Active cars of the type + category. */
  total: number;
  /** Of those, cars with no hold overlapping the window. */
  free: number;
  /** Pending reservations of the same type + category overlapping the window (no car held). */
  pending: { id: string; number: string }[];
};

export type TypeAvailabilityState = "available" | "tight" | "none";

/** `none`: no car free. `tight`: pending reservations already ask for every free car. */
export function typeAvailabilityState(a: TypeAvailability): TypeAvailabilityState {
  if (a.free === 0) return "none";
  if (a.pending.length >= a.free) return "tight";
  return "available";
}

export function typeAvailabilityMessage(a: TypeAvailability): string {
  if (a.total === 0) return "No active cars of this type";
  const head = `${a.free} of ${a.total} free`;
  if (!a.pending.length) return head;
  return `${head} · pending: ${a.pending.map((p) => p.number).join(", ")}`;
}
