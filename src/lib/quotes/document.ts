/**
 * What a client sees of a quotation: the view model shared by the PDF, the
 * share page and the copy text. Pure. Built from the stored row only
 * (inputs, result, snapshot), so issued quotations never change when rates,
 * clients or vehicles change. Carries no internal fields (no emails, notes,
 * rate card id).
 */
import { BUILT_IN_CATALOG, PRICING_BASIS_LABELS, SERVICE_LABELS, foldMarkupForClient, foldSelfDriveForClient, terminalFeePct, vehicleRowLabel, type BodyType, type Category, type Service, type VehicleCatalog } from "@/lib/pricing";
import { manilaParts } from "@/lib/time";
import type { QuoteResult } from "./engine";
import type { TripForm } from "./schema";

export type Business = {
  name: string;
  address: string;
  mobile: string;
  landline: string;
  email: string;
  /** Registered company name for formal quotations (e.g. "J-MaVe Ventures Co."). */
  legalName?: string;
  /** Bank deposit details printed on formal quotations; blank = not printed. */
  bankDetails?: string;
};

/** Names frozen when the quotation is saved/issued. */
export type QuoteSnapshot = {
  clientName: string | null;
  clientFbName: string | null;
  vehicleName: string | null;
  consultantName: string | null;
};

export type EffectiveStatus = "draft" | "issued" | "accepted" | "expired" | "lost" | "cancelled";

export const STATUS_LABELS: Record<EffectiveStatus, string> = {
  draft: "Draft",
  issued: "Issued",
  accepted: "Accepted",
  expired: "Expired",
  lost: "Lost",
  cancelled: "Cancelled",
};

/** `expired` is computed on read (issued and past `valid_until`) and also stored by the nightly job (Phase 3). */
export function effectiveStatus(
  row: { status: EffectiveStatus; validUntil: Date | null },
  now: Date = new Date(),
): EffectiveStatus {
  if (row.status === "issued" && row.validUntil && row.validUntil.getTime() < now.getTime()) return "expired";
  return row.status;
}

/** One trip of a combined quotation, as the client sees it. */
export type DocTrip = Pick<QuoteDoc, "startAt" | "endAt" | "vehicleLabel" | "vehicleName" | "bodyLabel" | "categoryLabel" | "form" | "result"> & { no: number };

export type QuoteDoc = {
  number: string | null;
  kind: "quick" | "formal";
  service: Service;
  status: EffectiveStatus;
  issuedAt: Date | null;
  validUntil: Date | null;
  startAt: Date;
  endAt: Date;
  business: Business;
  consultantName: string | null;
  clientName: string | null;
  clientFbName: string | null;
  /** "Wigo (Compact)" with a vehicle, else "Sedan Primo" / "Compact". */
  vehicleLabel: string;
  /** The specific vehicle's name when one was chosen (formal quotation "Unit model"). */
  vehicleName?: string | null;
  bodyLabel: string;
  categoryLabel: string | null;
  form: TripForm;
  /** With `trips`: the totals of all trips (`combineResults`); read days, hours and remarks from the trips. */
  result: QuoteResult;
  /** Combined quotation (2+ trips), trip 1 first; the fields above then describe trip 1. */
  trips?: DocTrip[];
  /** The booking made from this quotation is confirmed (or later): the status reads "Confirmed". */
  reservationConfirmed?: boolean;
};

/** Draft = formal quotation not issued yet: printable, marked DRAFT, no number. */
export function isDraft(doc: Pick<QuoteDoc, "kind" | "status">): boolean {
  return doc.kind === "formal" && doc.status === "draft";
}

/** Quick estimates (no number, never a client copy). */
export function isEstimate(doc: Pick<QuoteDoc, "kind">): boolean {
  return doc.kind === "quick";
}

/** `Sedan Primo`. Pass the rate card catalog for rows added on a card (otherwise their keys are humanised). */
export function bodyLabel(bodyType: BodyType, category: Category | null, catalog: VehicleCatalog = BUILT_IN_CATALOG): string {
  return vehicleRowLabel(catalog, bodyType, category);
}

export function vehicleLabel(
  vehicleName: string | null,
  bodyType: BodyType,
  category: Category | null,
  catalog: VehicleCatalog = BUILT_IN_CATALOG,
): string {
  const body = bodyLabel(bodyType, category, catalog);
  return vehicleName ? `${vehicleName} (${body})` : body;
}

// ---------------------------------------------------------------------------
// Formatting (deterministic: same text on server, client and in tests)
// ---------------------------------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `11:30 AM` (Manila) */
export function fmtTime(d: Date): string {
  const p = manilaParts(d);
  const h = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h}:${String(p.minute).padStart(2, "0")} ${p.hour < 12 ? "AM" : "PM"}`;
}

/** `Nov 22, 11:30 AM` */
export function fmtShortDateTime(d: Date): string {
  const p = manilaParts(d);
  return `${MONTHS[p.month - 1]} ${p.day}, ${fmtTime(d)}`;
}

/** `Nov 24, 2026` */
export function fmtDate(d: Date): string {
  const p = manilaParts(d);
  return `${MONTHS[p.month - 1]} ${p.day}, ${p.year}`;
}

const weekdayFmt = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", weekday: "short" });

/** `Fri, Dec 4, 2026` (Manila). The weekday helps staff catch a wrong date. */
export function fmtDayDate(d: Date): string {
  return `${weekdayFmt.format(d)}, ${fmtDate(d)}`;
}

/** `Nov 24, 2026 11:30 AM` */
export function fmtDateTime(d: Date): string {
  return `${fmtDate(d)} ${fmtTime(d)}`;
}

const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** `September 11, 2026` (Manila), for letters. */
export function fmtLongDate(d: Date): string {
  const p = manilaParts(d);
  return `${LONG_MONTHS[p.month - 1]} ${p.day}, ${p.year}`;
}

const amountFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 158000 → `1,580.00`; -7900 → `-79.00` (no currency sign). */
export function fmtAmount(centavos: number): string {
  return `${centavos < 0 ? "-" : ""}${amountFmt.format(Math.abs(centavos) / 100)}`;
}

/** 158000 → `₱1,580.00`; -7900 → `-₱79.00`. */
export function fmtPeso(centavos: number): string {
  return `${centavos < 0 ? "-" : ""}₱${amountFmt.format(Math.abs(centavos) / 100)}`;
}

/** E.164 PH → `0919 073 7627` / `(082) 282-0843`. */
export function fmtPhone(e164: string): string {
  const local = e164.startsWith("+63") ? `0${e164.slice(3)}` : e164;
  if (/^09\d{9}$/.test(local)) return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
  if (/^0\d{9}$/.test(local)) return `(${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}`;
  return local;
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Days and hours text: `1 day`, `1 day (12 hours)`, `2 days + 8 hours`. */
export function durationText(doc: Pick<QuoteDoc, "result">): string {
  const r = doc.result;
  if (r.service === "self_drive") {
    const i = r.inputs;
    const base = i.hoursTier === 24 ? plural(i.days, "day") : `${plural(i.days, "day")} (${i.hoursTier} hours)`;
    return i.additionalHoursBlock ? `${base} + ${i.additionalHoursBlock} hours` : base;
  }
  const hours = r.contractMinutes / 60;
  return `${plural(r.billingDays, "day")} · ${Number.isInteger(hours) ? hours : hours.toFixed(1)} hours/day (${r.hoursTier}h package)`;
}

/** Line label as printed: the rental line carries the day count. */
export function printedLabel(line: { code: string; label: string; remark: string }, doc: Pick<QuoteDoc, "result">): string {
  if (line.code !== "rental" || line.remark.includes("flat rate")) return line.label;
  const days = doc.result.service === "self_drive" ? doc.result.inputs.days : doc.result.billingDays;
  return `${line.label} (${plural(days, "day")})`;
}

export type Totals = { label: string; amount: number; strong?: boolean }[];

/**
 * The mark-up is never shown to the client (decision 2026-12-02): pricing
 * folds it into the rental line and the sub total. Self-Drive also drops the
 * standard rate behind a custom one. Idempotent.
 */
export function clientResult<R extends QuoteResult>(r: R): R {
  return (r.service === "with_driver" ? foldMarkupForClient(r) : foldSelfDriveForClient(r)) as R;
}

export const WHT_LABEL = "Less 2% withholding tax";
export const SD_WHT_LABEL = "Less 5% withholding tax";
export const AMOUNT_PAYABLE_LABEL = "Amount payable";
export const RENTAL_PAYABLE_LABEL = "Rental payable";

/** The highlighted Self-Drive rental amount: after the 5% when the client withholds. */
export function sdPayableLabel(doc: Pick<QuoteDoc, "result">): string {
  return doc.result.service === "self_drive" && doc.result.withholdingTax ? RENTAL_PAYABLE_LABEL : "Rental total";
}

/**
 * With Driver documents print totals only, so the driver's meal gets its own
 * sentence: "Total includes the driver's meal: ₱200.00 × 3 days = ₱600.00."
 */
export function mealNote(doc: Pick<QuoteDoc, "result"> & Partial<Pick<QuoteDoc, "trips">>): string | null {
  const r = doc.result;
  if (doc.trips) {
    const meals = r.lines.filter((l) => l.code === "meal").reduce((s, l) => s + l.amount, 0);
    return r.service === "with_driver" && meals ? `Total includes the driver's meals: ${fmtPeso(meals)}.` : null;
  }
  const meal = r.service === "with_driver" ? r.lines.find((l) => l.code === "meal") : undefined;
  if (r.service !== "with_driver" || !meal) return null;
  return `Total includes the driver's meal: ${fmtPeso(meal.amount / r.billingDays)} × ${plural(r.billingDays, "day")} = ${fmtPeso(meal.amount)}.`;
}

/** The highlighted With Driver total: the amount payable when 2% is withheld. */
export function wdPayableLabel(doc: Pick<QuoteDoc, "result">): string {
  const r = doc.result;
  return r.service === "with_driver" && r.withholdingTax ? AMOUNT_PAYABLE_LABEL : "Grand total";
}

/** Totals block under the lines, per service (quote-documents.md §2.8, §3.6). */
export function totalsFor(doc: Pick<QuoteDoc, "result">): Totals {
  const r = doc.result;
  if (r.service === "self_drive") {
    const out: Totals = [];
    if (r.discounts.length) out.push({ label: "Subtotal", amount: clientResult(r).subtotal });
    out.push({ label: "Rental total", amount: r.total, strong: true });
    if (r.withholdingTax) {
      out.push({ label: SD_WHT_LABEL, amount: -r.withholdingTax });
      out.push({ label: RENTAL_PAYABLE_LABEL, amount: r.rentalPayable, strong: true });
    }
    return out;
  }
  const c = clientResult(r);
  const out: Totals = [{ label: "Sub total", amount: c.subtotal }];
  if (c.terminalFees.rental) out.push({ label: `Terminal fee ${terminalFeePct(c.inputs)} (card)`, amount: c.terminalFees.rental });
  if (c.terminalFees.reservation) out.push({ label: `Terminal fee ${terminalFeePct(c.inputs)} (reservation, card)`, amount: c.terminalFees.reservation });
  out.push({ label: "Grand total", amount: c.grandTotal, strong: true });
  if (c.withholdingTax) {
    out.push({ label: WHT_LABEL, amount: -c.withholdingTax });
    out.push({ label: AMOUNT_PAYABLE_LABEL, amount: c.amountPayable, strong: true });
  }
  return out;
}

/**
 * With Driver client copy totals (old CLIENTS COPY WDRIVER): no charge lines,
 * only the sub total, any discount or card fee, the grand total, and the
 * 2% withholding tax with the amount payable when the client withholds.
 */
export function wdClientTotals(doc: Pick<QuoteDoc, "result">): Totals {
  const r = doc.result;
  if (r.service !== "with_driver") return totalsFor(doc);
  const [sub, ...rest] = totalsFor(doc);
  return [sub, ...r.discounts.map((d) => ({ label: d.label, amount: d.amount })), ...rest];
}

/**
 * With Driver formal quotation: one rate per travel day, like the formal
 * quotation J-MaVe sends ("October 13: 7,200php (Within DVO rate) 12hrs").
 * The daily rate is the sub total ÷ billing days when it splits evenly to the
 * centavo; null when it does not (one-off lines such as carwash or the
 * service fee can leave a remainder), and the annex then prints one row.
 */
export function wdDailyRate(doc: Pick<QuoteDoc, "result">): number | null {
  const r = doc.result;
  if (r.service !== "with_driver" || r.billingDays < 1) return null;
  const subtotal = clientResult(r).subtotal;
  return subtotal % r.billingDays === 0 ? subtotal / r.billingDays : null;
}

/** `Trip 2 · Nov 27, 2026` */
export function tripTitle(t: Pick<DocTrip, "no" | "startAt">): string {
  return `Trip ${t.no} · ${fmtDate(t.startAt)}`;
}

/** Schedule of a trip: `Nov 25, 8:30 AM – Nov 27, 6:30 PM`. */
export function tripSchedule(t: Pick<DocTrip, "startAt" | "endAt">): string {
  return `${fmtShortDateTime(t.startAt)} – ${fmtShortDateTime(t.endAt)}`;
}

/** Where a trip goes: With Driver pick-up → drop-off, else area of use → destination. */
export function tripRoute(t: Pick<DocTrip, "form" | "result">): string {
  const f = t.form;
  const [from, to] = t.result.service === "with_driver" ? [f.pickupPlace, f.dropoffPlace || f.destination] : [f.areaFrom || "Davao City", f.destination];
  return [from, to].filter(Boolean).join(" → ") || "—";
}

/** Price of a trip in the combined list: Self-Drive rental total, With Driver sub total (discounts and fees follow below the list). */
export function tripAmount(t: Pick<DocTrip, "result">): number {
  const r = clientResult(t.result);
  return r.service === "self_drive" ? r.total : r.subtotal;
}

/** Totals under the trip list; the trip amounts add up to its first row. */
export function combinedTotals(doc: Pick<QuoteDoc, "result">): Totals {
  return doc.result.service === "self_drive" ? totalsFor(doc).filter((t) => t.label !== "Subtotal") : wdClientTotals(doc);
}

/** Excess-hour rates of a combined quotation, each different one once. */
export function tripExcessHours(trips: readonly DocTrip[]): string {
  return [...new Set(trips.map((t) => (t.result.service === "with_driver" ? excessHourText(t, PRICING_BASIS_LABELS[t.result.inputs.pricingBasis]) : null)).filter(Boolean))].join("; ");
}

/** One row of a printed charge breakdown. `amount` null = not charged. */
export type BreakdownRow = { label: string; remark: string; amount: number | null; less: boolean; muted: boolean };

/**
 * The old Self-Drive client copy always printed the same charge rows, in this
 * order, so clients see what was and was not charged. Engine codes per row.
 */
const SD_FIXED_ROWS: { label: string; codes: string[] }[] = [
  { label: "Rental rate", codes: ["rental"] },
  { label: "Additional hours", codes: ["additional_hours"] },
  { label: "Collision damage waiver (CDW)", codes: ["cdw"] },
  { label: "Carwash", codes: ["carwash"] },
  { label: "Delivery fee", codes: ["delivery_fee"] },
  { label: "Pick-up fee", codes: ["pickup_fee"] },
  { label: "OT premium", codes: ["ot_premium"] },
  { label: "Beyond operating hours", codes: ["beyond_hours"] },
  { label: "Hourly extension", codes: ["extension"] },
];

/**
 * Self-Drive "Detailed breakdown of charges" (old CLIENTS COPY rows): the
 * fixed rows (0 when not charged), then any other engine line (fuel, excess
 * mileage, free hours…), then "Less: promo discount" and "Less: other
 * discounts" (each actual discount listed in its remark). Reads engine lines
 * only; every engine amount appears exactly once.
 */
export function sdBreakdown(doc: Pick<QuoteDoc, "result">): BreakdownRow[] | null {
  const r = doc.result;
  if (r.service !== "self_drive") return null;
  const used = new Set<number>();
  const rows: BreakdownRow[] = [];
  for (const fixed of SD_FIXED_ROWS) {
    const hits = r.lines.map((l, i) => ({ l, i })).filter(({ l }) => fixed.codes.includes(l.code));
    hits.forEach(({ i }) => used.add(i));
    if (!hits.length) {
      rows.push({ label: fixed.label, remark: "", amount: null, less: false, muted: true });
      continue;
    }
    const label = fixed.codes[0] === "rental" ? printedLabel(hits[0].l, doc) : hits.length === 1 && fixed.codes[0] === "additional_hours" ? hits[0].l.label : fixed.label;
    rows.push({ label, remark: hits.map(({ l }) => l.remark).filter(Boolean).join("; "), amount: hits.reduce((s, { l }) => s + l.amount, 0), less: false, muted: false });
  }
  r.lines.forEach((l, i) => {
    if (!used.has(i)) rows.push({ label: printedLabel(l, doc), remark: l.remark, amount: l.amount, less: l.amount < 0, muted: false });
  });
  const promo = r.discounts.filter((d) => d.code.startsWith("promo"));
  const other = r.discounts.filter((d) => !d.code.startsWith("promo"));
  for (const [label, list] of [
    ["Less: promo discount", promo],
    ["Less: other discounts", other],
  ] as const) {
    rows.push({
      label,
      remark: list.map((d) => (d.remark ? `${d.label}: ${d.remark}` : d.label)).join("; "),
      amount: list.length ? list.reduce((s, d) => s + d.amount, 0) : null,
      less: list.length > 0,
      muted: list.length === 0,
    });
  }
  return rows;
}

/** With Driver excess-hour rate as printed: `SUV ₱550.00 / hr (ALL IN PACKAGE)`. */
export function excessHourText(doc: Pick<QuoteDoc, "result" | "bodyLabel">, basisLabel: string): string | null {
  const r = doc.result;
  if (r.service !== "with_driver") return null;
  const ehr = r.supplemental.find((l) => l.code === "excess_hour");
  return ehr ? `${doc.bodyLabel} ${fmtPeso(ehr.amount)} / hr (${basisLabel})` : null;
}

/** Self-Drive "Amounts payable" block (quote-documents.md §2.8). */
export function sdPayable(doc: Pick<QuoteDoc, "result">) {
  const r = doc.result;
  if (r.service !== "self_drive") return null;
  const p = r.payable;
  const rows: Totals = [];
  if (p.reservationFee) rows.push({ label: "Reservation fee (today)", amount: p.reservationFee });
  rows.push({ label: "Delivery fee (today)", amount: p.deliveryFee });
  if (p.terminalFees.reservation) rows.push({ label: "Terminal fee, reservation (card)", amount: p.terminalFees.reservation });
  if (p.terminalFees.rental) rows.push({ label: "Terminal fee, rental (card)", amount: p.terminalFees.rental });
  if (p.terminalFees.deposit) rows.push({ label: "Terminal fee, deposit (card)", amount: p.terminalFees.deposit });
  rows.push({ label: "Balance on release", amount: p.balanceOnRelease });
  rows.push({ label: "Total contract value", amount: p.totalContractValue, strong: true });
  return rows;
}

/**
 * Plain text for Messenger / WhatsApp (Phase 1c brief §7). Amounts are
 * right-aligned in a monospace-friendly column.
 */
export function quoteText(doc: QuoteDoc): string {
  const r = clientResult(doc.result);
  const head = `${doc.business.name} — ${doc.number ?? "ESTIMATE"}`;
  const sub = [SERVICE_LABELS[doc.service], ...(doc.trips ? [`${doc.trips.length} trips`] : [doc.vehicleLabel, tripSchedule(doc)])].join(" · ");

  const after: [number, string][] = [];
  let body: [number, string][];
  if (doc.trips) {
    body = doc.trips.map((t) => [tripAmount(t), `Trip ${t.no} · ${t.vehicleLabel} · ${tripSchedule(t)}`]);
    after.push(...combinedTotals(doc).map((t): [number, string] => [t.amount, t.label]));
    if (r.service === "self_drive" && r.payable.deposit) after.push([r.payable.deposit, "Refundable deposit"]);
  } else if (r.service === "self_drive") {
    body = [...r.lines, ...r.discounts].map((l) => [l.amount, printedLabel(l, doc)]);
    after.push([r.total, "Rental total"]);
    if (r.withholdingTax) after.push([-r.withholdingTax, SD_WHT_LABEL], [r.rentalPayable, RENTAL_PAYABLE_LABEL]);
    if (r.payable.terminalFees.rental) after.push([r.payable.terminalFees.rental, "Terminal fee (card)"]);
    if (r.payable.deposit) after.push([r.payable.deposit, "Refundable deposit"]);
  } else {
    // With Driver: totals only, no charge lines (like the client copy).
    const [sub, ...rest] = wdClientTotals(doc);
    body = [[sub.amount, sub.label]];
    after.push(...rest.map((t): [number, string] => [t.amount, t.label]));
  }
  const width = Math.max(...[...body, ...after].map(([a]) => fmtAmount(a).length));
  const row = ([a, label]: [number, string]) => `${fmtAmount(a).padStart(width)}  ${label}`;

  const out = [head, sub, ...body.map(row), "-".repeat(width), ...after.map(row)];
  const meal = mealNote(doc);
  if (meal) out.push(meal);
  if (doc.validUntil) out.push(`Valid until ${fmtDateTime(doc.validUntil)}`);
  if (!doc.number) out.push("Estimate only. Rates are confirmed once a formal quotation is issued.");
  return out.join("\n");
}

/** `QTN-2026-929_Juan-Dela-Cruz.pdf` / `Estimate_2026-11-23_1030.pdf` (quote-documents.md §4). */
export function pdfFileName(
  doc: Pick<QuoteDoc, "number" | "clientName" | "issuedAt"> & Partial<Pick<QuoteDoc, "kind" | "status">>,
  now: Date = new Date(),
  variant: "client_copy" | "formal" = "client_copy",
): string {
  const p = manilaParts(doc.issuedAt ?? now);
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${p.year}-${pad(p.month)}-${pad(p.day)}_${pad(p.hour)}${pad(p.minute)}`;
  const slug = fileSlug(doc.clientName);
  const kind = variant === "formal" ? "Formal-Quotation" : null;
  if (!doc.number) {
    if (doc.kind === "formal" && doc.status === "draft") {
      return `${["DRAFT", kind, slug].filter(Boolean).join("_")}_${stamp}.pdf`;
    }
    return `Estimate_${stamp}.pdf`;
  }
  return `${[doc.number, kind, slug].filter(Boolean).join("_")}.pdf`;
}

/** ASCII file-name slug: `Juan Dela Cruz` → `Juan-Dela-Cruz`. */
export function fileSlug(name: string | null | undefined): string {
  return (name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
