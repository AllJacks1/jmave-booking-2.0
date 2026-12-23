/**
 * Vehicle Rental Agreement (VRA): the turnover form signed when the car goes
 * out and comes back. Rows, order and arithmetic follow the paper form staff
 * use today (the "Self-Driven and With Driver" Google Sheets VRA): client and
 * vehicle blocks with out/in readings, a releasing and a returning column
 * (each with Cash / Gcash / Paymaya / Bank cells), total turnover collection,
 * additional charges on return, the Total Due − Releasing = Returning −
 * Deposit = Remaining equation, and the For Finance and Sales block.
 * Pure: built from rows the service loads; integer centavos; only sums what
 * the booking already holds.
 */
import type { PaymentMethod, PaymentType } from "@/lib/bookings/constants";
import { computeLedger, type Ledger } from "@/lib/bookings/ledger";
import type { Business } from "@/lib/quotes/document";
import type { Service } from "@/lib/pricing/types";

export type VraReading = {
  /** Actual check-in time; null = not recorded yet (blank line on paper). */
  at: Date | null;
  odometerKm: number | null;
  fuelEighths: number | null;
  inspector: string | null;
  /** Release: delivered to the client. Return: picked up from the client. */
  delivery: boolean;
  notes: string | null;
};

export type VraCharge = {
  kind: string;
  code: string | null;
  label: string;
  amount: number;
  source: "quote" | "check_in" | "manual";
  /** When the charge was added; decides the releasing or returning column. */
  createdAt: Date;
};

export type VraPayment = {
  type: PaymentType;
  direction: "in" | "out";
  method: PaymentMethod;
  amount: number;
  paidAt: Date;
  voided: boolean;
};

export type VraInput = {
  number: string;
  issuedAt: Date;
  issuedByName: string | null;
  business: Business;
  booking: {
    number: string;
    service: Service;
    startAt: Date;
    endAt: Date;
    destination: string | null;
    deliveryAddress: string | null;
    pickupAddress: string | null;
    sourceLabel: string | null;
    itinerary: string | null;
    driverName: string | null;
    driverPhone: string | null;
    driverNameOnLicense: string | null;
    driversLicenseNo: string | null;
    idsPresented: string[];
  };
  client: {
    name: string | null;
    fbName: string | null;
    phone: string | null;
    email: string | null;
    birthday: string | null;
    address: string | null;
    altName: string | null;
    altPhone: string | null;
    type: "individual" | "corporate";
    company: string | null;
  };
  vehicle: { name: string | null; plate: string | null; bodyLabel: string | null };
  release: VraReading;
  return: VraReading;
  extensions: { from: Date | null; to: Date | null; at: Date }[];
  /** Mileage allowance per billed day (Self-Drive rate card), null when unknown. */
  allowanceKmPerDay: number | null;
  billedDays: number;
  /** Rates printed beside the additional charges; null = unknown (blank line). */
  rates: { perKm: number | null; perHour: number | null };
  /** Refundable deposit asked on the quotation; null when there is none on file. */
  depositRequired: number | null;
  charges: VraCharge[];
  payments: VraPayment[];
};

/** The paper's four payment columns. Card and Other print under Bank. */
export const VRA_COLUMNS = ["cash", "gcash", "paymaya", "bank"] as const;
export type VraColumn = (typeof VRA_COLUMNS)[number];
export const VRA_COLUMN_LABELS: Record<VraColumn, string> = { cash: "Cash", gcash: "Gcash", paymaya: "Paymaya", bank: "Bank" };
export type ColumnSplit = Record<VraColumn, number> & { total: number };

/** A money row of the releasing / returning grid; null = blank line. */
export type VraRow = { label: string; releasing: number | null; returning: number | null; detail: string | null };

/** A "from … to …" coverage line on either side. */
export type VraCoverage = { label: string; releasing: { from: Date; to: Date } | null; returning: { from: Date; to: Date } | null };

/** An additional charge on return: quantity × rate = amount. */
export type VraAdditional = {
  label: string;
  qtyLabel: string;
  qty: string | null;
  rateLabel: string;
  rate: number | null;
  amount: number | null;
};

export type VraDoc = VraInput & {
  ledger: Ledger;
  mileage: { allowanceKm: number | null; actualKm: number | null; excessKm: number | null };
  /** Daily rental rate (rental line ÷ billed days), printed as "Rental Rate". */
  rentalRate: number | null;
  /** Rows in paper order. Coverage lines sit between them (see `layout`). */
  rows: {
    reservation: VraRow;
    rental: VraRow;
    discount: VraRow;
    cdw: VraRow;
    rentalExt1: VraRow;
    cdwExt1: VraRow;
    rentalExt2: VraRow;
    cdwExt2: VraRow;
    carwash: VraRow;
    delivery: VraRow;
    beyond: VraRow;
    pickup: VraRow;
    other: VraRow;
  };
  coverage: { rental: VraCoverage; ext1: VraCoverage; ext2: VraCoverage };
  additional: VraAdditional[];
  /** Charges that fit no row (fuel shortage, tolls…), for the "Other expenses" line. */
  otherExpenses: { label: string; amount: number }[];
  /** Payments by phase, on the paper's columns. */
  collections: {
    reservation: ColumnSplit;
    releasing: ColumnSplit;
    returning: ColumnSplit;
    deposit: ColumnSplit;
    refunds: ColumnSplit;
  };
  totals: {
    /** TOTAL TURNOVER COLLECTION: charges in the releasing column (the RF is a payment, not in it). */
    turnover: number;
    /** Charges in the returning column (extensions after release). */
    turnoverReturning: number;
    reservationPaid: number;
    /** Deposit on the form: collected, else as quoted. */
    deposit: number;
    /** (TOC − RF) + DEPOSIT: cash to receive at release. */
    cashOnRelease: number;
    /** RECEIVING COLLECTION: returning column + additional charges. */
    receiving: number;
  };
  /** Total Due − Releasing Amount = Returning Amount − Deposit = Remaining Bal. */
  overview: {
    totalDue: number;
    releasingAmount: number;
    returningAmount: number;
    deposit: number;
    /** Negative: deposit to return to the client. Positive: to collect. */
    remainingBalance: number;
  };
};

function emptyColumns(): ColumnSplit {
  return { cash: 0, gcash: 0, paymaya: 0, bank: 0, total: 0 };
}

/** Card and Other have no column on the paper form: they go under Bank. */
export function columnOf(method: PaymentMethod): VraColumn {
  return method === "cash" || method === "gcash" || method === "paymaya" ? method : "bank";
}

function add(split: ColumnSplit, method: PaymentMethod, amount: number) {
  split[columnOf(method)] += amount;
  split.total += amount;
}

export function sumColumns(...splits: ColumnSplit[]): ColumnSplit {
  const out = emptyColumns();
  for (const sp of splits) {
    for (const c of VRA_COLUMNS) out[c] += sp[c];
    out.total += sp.total;
  }
  return out;
}

/**
 * Quotation line codes per paper row. Negative quoted lines are discounts,
 * except the withholding tax (BIR 2307), which goes on Other Charges.
 */
const QUOTE_ROWS: Record<string, keyof VraDoc["rows"]> = {
  rental: "rental",
  additional_hours: "rental",
  extension: "rental",
  driver_fee: "rental",
  driver_first_day: "rental",
  driver_last_day: "rental",
  driver_standby: "rental",
  additional_hours_driver: "rental",
  // The mark-up is hidden from the client: folded into the rental rate.
  markup: "rental",
  cdw: "cdw",
  carwash: "carwash",
  delivery_fee: "delivery",
  pickup_fee: "pickup",
  beyond_hours: "beyond",
};

const isExcessKm = (c: VraCharge) => c.kind === "excess_km";
const isLate = (c: VraCharge) => c.code === "check_in_late_return";
const isOt = (c: VraCharge) => c.kind === "ot";
const isDowntime = (c: VraCharge) => c.kind === "other" && /downtime/i.test(c.label);
const isDamage = (c: VraCharge) => c.kind === "damage";
const isExtension = (c: VraCharge) => c.kind === "extension" && !isLate(c);

/** `amount ÷ rate` when it divides evenly, as text. */
function qtyFrom(amount: number | null, rate: number | null): string | null {
  if (!amount || !rate || amount % rate !== 0) return null;
  return (amount / rate).toLocaleString("en-PH");
}

export function buildVraDoc(input: VraInput): VraDoc {
  const live = input.payments.filter((p) => !p.voided);
  const ledger = computeLedger(
    input.charges.map((c) => ({ amountCentavos: c.amount })),
    live.map((p) => ({ type: p.type, direction: p.direction, amountCentavos: p.amount, voidedAt: null })),
  );

  // Mileage: allowance × billed days; actual = odometer in − out.
  const allowanceKm = input.allowanceKmPerDay !== null && input.booking.service === "self_drive" ? input.allowanceKmPerDay * input.billedDays : null;
  const actualKm =
    input.release.odometerKm !== null && input.return.odometerKm !== null ? Math.max(0, input.return.odometerKm - input.release.odometerKm) : null;
  const excessKm = allowanceKm !== null && actualKm !== null ? Math.max(0, actualKm - allowanceKm) : null;

  // Releasing column: quoted, or added before the car went out. Returning: added after.
  const releaseAt = input.release.at;
  const onRelease = (c: VraCharge) => c.source === "quote" || releaseAt === null || c.createdAt.getTime() <= releaseAt.getTime();

  const rows: VraDoc["rows"] = {
    reservation: { label: "Reservation Fee", releasing: null, returning: null, detail: null },
    rental: { label: "Rental Rate Regular", releasing: null, returning: null, detail: null },
    discount: { label: "Discount Rate", releasing: null, returning: null, detail: null },
    cdw: { label: "CDW Coverage", releasing: null, returning: null, detail: null },
    rentalExt1: { label: "Rental Extension 1", releasing: null, returning: null, detail: null },
    cdwExt1: { label: "CDW Extension 1", releasing: null, returning: null, detail: null },
    rentalExt2: { label: "Rental Extension 2", releasing: null, returning: null, detail: null },
    cdwExt2: { label: "CDW Extension 2", releasing: null, returning: null, detail: null },
    carwash: { label: "Carwash Fee", releasing: null, returning: null, detail: null },
    delivery: { label: "Delivery Fee", releasing: null, returning: null, detail: null },
    beyond: { label: "Beyond Operating Hours", releasing: null, returning: null, detail: null },
    pickup: { label: "Pick-Up Fee", releasing: null, returning: null, detail: null },
    other: { label: "Other Charges", releasing: null, returning: null, detail: null },
  };
  const put = (key: keyof VraDoc["rows"], c: VraCharge) => {
    const row = rows[key];
    const side = onRelease(c) ? "releasing" : "returning";
    row[side] = (row[side] ?? 0) + c.amount;
    if (key === "other") row.detail = [row.detail, c.label].filter(Boolean).join("; ");
  };

  const additionalHits: Record<string, VraCharge[]> = { km: [], late: [], ot: [], downtime: [], damage: [] };
  const otherExpenses: { label: string; amount: number }[] = [];
  let rentalExt = 0;
  let cdwExt = 0;
  for (const c of input.charges) {
    if (c.source === "quote") {
      put(c.code === "withholding_tax" ? "other" : c.amount < 0 ? "discount" : (QUOTE_ROWS[c.code ?? ""] ?? "other"), c);
      continue;
    }
    if (isExcessKm(c)) additionalHits.km.push(c);
    else if (isLate(c)) additionalHits.late.push(c);
    else if (isOt(c)) additionalHits.ot.push(c);
    else if (isDowntime(c)) additionalHits.downtime.push(c);
    else if (isDamage(c)) additionalHits.damage.push(c);
    else if (isExtension(c) && /cdw/i.test(c.label)) put(++cdwExt >= 2 ? "cdwExt2" : "cdwExt1", c);
    else if (isExtension(c)) put(++rentalExt >= 2 ? "rentalExt2" : "rentalExt1", c);
    else {
      put("other", c);
      otherExpenses.push({ label: c.label, amount: c.amount });
    }
  }

  // Payments by phase: RF on its own; other money in at/before release = releasing.
  const collections = {
    reservation: emptyColumns(),
    releasing: emptyColumns(),
    returning: emptyColumns(),
    deposit: emptyColumns(),
    refunds: emptyColumns(),
  };
  for (const p of live) {
    const signed = p.direction === "in" ? p.amount : -p.amount;
    if (p.type === "deposit") add(collections.deposit, p.method, signed);
    else if (p.type === "deposit_refund") add(collections.refunds, p.method, p.direction === "out" ? p.amount : -p.amount);
    else if (p.type === "reservation_fee") add(collections.reservation, p.method, signed);
    else if (!releaseAt || p.paidAt.getTime() <= releaseAt.getTime()) add(collections.releasing, p.method, signed);
    else add(collections.returning, p.method, signed);
  }
  const reservationPaid = collections.reservation.total;
  if (reservationPaid) rows.reservation.releasing = reservationPaid;

  // Coverage: booked period (before extensions), then each extension's period.
  const exts = input.extensions.filter((e) => e.from && e.to) as { from: Date; to: Date; at: Date }[];
  const bookedEnd = exts[0]?.from ?? input.booking.endAt;
  const extSide = (e: { at: Date } | undefined, which: "releasing" | "returning") =>
    e ? ((releaseAt === null || e.at.getTime() <= releaseAt.getTime() ? "releasing" : "returning") === which ? e : null) : null;
  const coverageOf = (label: string, e: { from: Date; to: Date; at: Date } | undefined): VraCoverage => ({
    label,
    releasing: extSide(e, "releasing") ? { from: e!.from, to: e!.to } : null,
    returning: extSide(e, "returning") ? { from: e!.from, to: e!.to } : null,
  });
  const lastExt = exts.at(-1);
  const coverage: VraDoc["coverage"] = {
    rental: {
      label: "Rental Coverage",
      releasing: { from: input.booking.startAt, to: bookedEnd },
      returning: input.release.at && input.return.at ? { from: input.release.at, to: input.return.at } : null,
    },
    ext1: coverageOf("Extension Coverage 1", exts[0]),
    // Three or more extensions share the second line: from the second to the last.
    ext2: coverageOf("Extension Coverage 2", exts[1] && lastExt ? { from: exts[1].from, to: lastExt.to, at: exts[1].at } : undefined),
  };

  // Additional charges on return: quantity × rate = amount.
  const sum = (cs: VraCharge[]) => (cs.length ? cs.reduce((s, c) => s + c.amount, 0) : null);
  const kmAmount = sum(additionalHits.km);
  const lateAmount = sum(additionalHits.late);
  const rental = input.charges.find((c) => c.source === "quote" && c.code === "rental");
  // Mark-up included, as in the rental row, so the form does not give it away.
  const quotedMarkup = input.charges.find((c) => c.source === "quote" && c.code === "markup")?.amount ?? 0;
  const rentalAmount = rental ? rental.amount + quotedMarkup : 0;
  const rentalRate = rental ? (input.billedDays > 0 && rentalAmount % input.billedDays === 0 ? rentalAmount / input.billedDays : rentalAmount) : null;
  const downtimeAmount = sum(additionalHits.downtime);
  const additional: VraAdditional[] = [
    {
      label: "Excess Mileage",
      qtyLabel: "Excess Kilometers",
      qty: kmAmount && excessKm !== null ? excessKm.toLocaleString("en-PH") : null,
      rateLabel: "Mileage Rate",
      rate: input.rates.perKm,
      amount: kmAmount,
    },
    { label: "Excess Hours", qtyLabel: "Excess Hours", qty: qtyFrom(lateAmount, input.rates.perHour), rateLabel: "Hourly Rate", rate: input.rates.perHour, amount: lateAmount },
    { label: "OT Premium", qtyLabel: "No. of Hours", qty: null, rateLabel: "OTP Rate", rate: null, amount: sum(additionalHits.ot) },
    { label: "Downtime Cost", qtyLabel: "No. of Days", qty: qtyFrom(downtimeAmount, rentalRate), rateLabel: "Rental Rate", rate: rentalRate, amount: downtimeAmount },
    { label: "Damage Cost", qtyLabel: "No. of Pannels", qty: null, rateLabel: "Per Pannel", rate: null, amount: sum(additionalHits.damage) },
  ];

  const allRows = Object.values(rows).filter((r) => r !== rows.reservation);
  const turnover = allRows.reduce((s, r) => s + (r.releasing ?? 0), 0);
  const turnoverReturning = allRows.reduce((s, r) => s + (r.returning ?? 0), 0);
  const additionalTotal = additional.reduce((s, a) => s + (a.amount ?? 0), 0);
  const deposit = collections.deposit.total || input.depositRequired || 0;
  const receiving = turnoverReturning + additionalTotal;
  const totalDue = turnover + receiving;

  return {
    ...input,
    ledger,
    mileage: { allowanceKm, actualKm, excessKm },
    rentalRate,
    rows,
    coverage,
    additional,
    otherExpenses,
    collections,
    totals: { turnover, turnoverReturning, reservationPaid, deposit, cashOnRelease: turnover - reservationPaid + deposit, receiving },
    overview: {
      totalDue,
      releasingAmount: turnover,
      returningAmount: receiving,
      deposit,
      remainingBalance: receiving - deposit,
    },
  };
}

/** `VRA2026592_QTN-2026-929.pdf` */
export function vraFileName(doc: Pick<VraDoc, "number" | "booking">): string {
  return `${doc.number}_${doc.booking.number}.pdf`;
}
