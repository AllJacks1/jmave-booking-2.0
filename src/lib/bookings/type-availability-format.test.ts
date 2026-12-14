import { describe, expect, it } from "vitest";
import { typeAvailabilityMessage, typeAvailabilityState } from "./type-availability-format";

const p = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, number: `QTN-2026-${900 + i}` }));

describe("type availability display", () => {
  it("is available while free cars outnumber pending reservations", () => {
    expect(typeAvailabilityState({ total: 3, free: 2, pending: p(1) })).toBe("available");
    expect(typeAvailabilityMessage({ total: 3, free: 2, pending: [] })).toBe("2 of 3 free");
  });

  it("is tight when pending reservations already ask for every free car", () => {
    const a = { total: 3, free: 1, pending: p(1) };
    expect(typeAvailabilityState(a)).toBe("tight");
    expect(typeAvailabilityMessage(a)).toBe("1 of 3 free · pending: QTN-2026-900");
  });

  it("is none when no car is free, or the type has no cars", () => {
    expect(typeAvailabilityState({ total: 2, free: 0, pending: [] })).toBe("none");
    expect(typeAvailabilityMessage({ total: 0, free: 0, pending: [] })).toBe("No active cars of this type");
  });
});
