/** Invented VRA input for tests (no real client data). */
import type { VraInput } from "./document";

const at = (iso: string) => new Date(iso);

/** Invented booking: Self-Drive, 1 day, released and returned. */
export function vraInput(over: Partial<VraInput> = {}): VraInput {
  return {
    number: "VRA2026001",
    issuedAt: at("2026-11-22T02:00:00Z"),
    issuedByName: "Sam",
    business: { name: "J-MaVe Cars", address: "Davao City", mobile: "+639190000000", landline: "+63820000000", email: "info@example.com" },
    booking: {
      number: "QTN-2026-900",
      service: "self_drive",
      startAt: at("2026-11-22T02:00:00Z"),
      endAt: at("2026-11-23T02:00:00Z"),
      destination: "Within Davao City",
      deliveryAddress: null,
      pickupAddress: null,
      sourceLabel: "Facebook",
      itinerary: null,
      driverName: null,
      driverPhone: null,
      driverNameOnLicense: "Juan Dela Cruz",
      driversLicenseNo: "N00-00-000000",
      idsPresented: [],
    },
    client: {
      name: "Juan Dela Cruz",
      fbName: null,
      phone: "+639170000000",
      email: "juan@example.com",
      birthday: null,
      address: "Davao City",
      altName: null,
      altPhone: null,
      type: "individual",
      company: null,
    },
    vehicle: { name: "Wigo", plate: "ABC 1234", bodyLabel: "Compact" },
    release: { at: at("2026-11-22T02:10:00Z"), odometerKm: 1000, fuelEighths: 8, inspector: "Ops A", delivery: false, notes: null },
    return: { at: at("2026-11-23T02:30:00Z"), odometerKm: 1180, fuelEighths: 8, inspector: "Ops B", delivery: false, notes: null },
    extensions: [],
    allowanceKmPerDay: 150,
    billedDays: 1,
    rates: { perKm: 500, perHour: 25_000 },
    depositRequired: 200_000,
    charges: [
      { kind: "quoted", code: "rental", label: "Rental rate", amount: 158_000, source: "quote", createdAt: at("2026-11-20T02:00:00Z") },
      { kind: "quoted", code: "carwash", label: "Carwash", amount: 20_000, source: "quote", createdAt: at("2026-11-20T02:00:00Z") },
      { kind: "excess_km", code: "check_in_excess_km", label: "Excess mileage · 30 km × ₱5", amount: 15_000, source: "check_in", createdAt: at("2026-11-23T02:30:00Z") },
      { kind: "other", code: null, label: "Toll reimbursement", amount: 5_000, source: "manual", createdAt: at("2026-11-23T02:35:00Z") },
    ],
    payments: [
      { type: "reservation_fee", direction: "in", method: "gcash", amount: 50_000, paidAt: at("2026-11-20T02:00:00Z"), voided: false },
      { type: "rental", direction: "in", method: "cash", amount: 128_000, paidAt: at("2026-11-22T02:05:00Z"), voided: false },
      { type: "deposit", direction: "in", method: "cash", amount: 200_000, paidAt: at("2026-11-22T02:05:00Z"), voided: false },
      { type: "rental", direction: "in", method: "bank", amount: 99_999, paidAt: at("2026-11-22T02:06:00Z"), voided: true },
      { type: "rental", direction: "in", method: "card", amount: 10_000, paidAt: at("2026-11-23T02:40:00Z"), voided: false },
    ],
    ...over,
  };
}

