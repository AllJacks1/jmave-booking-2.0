/**
 * Combined quotations: one formal quotation with several trips (one number,
 * one total). Pure. Trip 1 is the quotation form itself; the others are full
 * trip forms in `extraTrips`. Client, payment, mark-up, tax and rewards are
 * set once on the form and apply to every trip; the reservation fee and the
 * rewards redemption are charged once, on trip 1.
 */
import { addDaysToKey, isDateKey, manilaToUtc } from "@/lib/time";
import { upgradeStoredResult, type QuoteResult } from "./engine";
import { MAX_TRIPS, quoteFormSchema, upgradeStoredForm, type QuoteForm, type QuoteFormInput, type TripForm, type TripFormInput } from "./schema";

/** Fields set once for the whole quotation. */
export const SHARED_FIELDS = [
  "service",
  "clientId",
  "clientName",
  "contactDesignation",
  "repeat",
  "notes",
  "fuelPrices",
  "withReservationFee",
  "reservationFee",
  "rentalMethod",
  "reservationMethod",
  "depositMethod",
  "clientType",
  "markupOn",
  "markupPct",
  "withholdingTax",
  "sdMarkupOn",
  "sdMarkupPct",
  "sdWithholdingTax",
  "rewardsMode",
  "rewardsPoints",
  "rewardsHours",
] as const satisfies readonly (keyof TripForm)[];

type SharedField = (typeof SHARED_FIELDS)[number];
const shared = <T extends TripFormInput>(form: T) => Object.fromEntries(SHARED_FIELDS.filter((k) => k in form).map((k) => [k, form[k]])) as Pick<T, SharedField>;

/** Every trip as a form the engine can price, trip 1 first. */
export function tripForms(form: QuoteForm): TripForm[] {
  const { extraTrips, ...main } = form;
  return [
    main,
    ...extraTrips.map(
      (t): TripForm => ({ ...t, ...shared(main), vehicleId: null, notes: "", withReservationFee: false, rewardsMode: "none", rewardsPoints: 0, rewardsHours: 0 }),
    ),
  ];
}

/** Adds a copy of trip `from` that starts when that trip ends (With Driver: the day after). */
export function addTrip(form: QuoteFormInput, from: number): QuoteFormInput {
  const { extraTrips = [], ...main } = form;
  if (extraTrips.length + 1 >= MAX_TRIPS) return form;
  const src: TripFormInput = from === 0 ? main : { ...main, ...extraTrips[from - 1], ...shared(main) };
  let { startDate, endDate } = src;
  // A half-typed date is copied as it is.
  if (isDateKey(startDate) && isDateKey(endDate)) {
    const span = Math.max(0, Math.round((manilaToUtc(endDate).getTime() - manilaToUtc(startDate).getTime()) / 86_400_000));
    startDate = main.service === "self_drive" ? endDate : addDaysToKey(startDate, Math.max(1, src.wdDays ?? 1));
    endDate = addDaysToKey(startDate, span);
  }
  return { ...form, extraTrips: [...extraTrips, { ...src, vehicleId: null, notes: "", startDate, endDate }] };
}

/** Removes a trip (0 = trip 1: trip 2 takes its place). The last trip stays. */
export function removeTrip(form: QuoteFormInput, index: number): QuoteFormInput {
  const { extraTrips = [], ...main } = form;
  if (!extraTrips.length) return form;
  if (index > 0) return { ...form, extraTrips: extraTrips.filter((_, i) => i !== index - 1) };
  const [next, ...rest] = extraTrips;
  return { ...main, ...next, ...shared(main), extraTrips: rest };
}

/** `quotations.extra_trips`: priced trips after trip 1 (their forms are in `inputs.extraTrips`). */
export type StoredTrip = { result: QuoteResult; startAt: string; endAt: string; bodyType: string; category: string | null };

export type QuotationTrip = {
  /** 1-based. */
  no: number;
  form: TripForm;
  result: QuoteResult;
  startAt: Date;
  endAt: Date;
  bodyType: string;
  category: string | null;
};

type StoredRow = { inputs: unknown; result: unknown; extraTrips: unknown; startAt: Date | null; endAt: Date | null; bodyType: string | null; category: string | null };

/** All priced trips of a stored quotation; empty while a draft does not price or for imported history. */
export function storedTrips(row: StoredRow): QuotationTrip[] {
  if (!row.result || !row.startAt || !row.endAt || !row.bodyType) return [];
  const forms = tripForms(quoteFormSchema.parse(upgradeStoredForm(row.inputs, row.result)));
  const extra = (row.extraTrips ?? []) as StoredTrip[];
  return [
    { no: 1, form: forms[0], result: upgradeStoredResult(row.result), startAt: row.startAt, endAt: row.endAt, bodyType: row.bodyType, category: row.category },
    ...extra.map((t, i) => ({
      no: i + 2,
      form: forms[i + 1],
      result: upgradeStoredResult(t.result),
      startAt: new Date(t.startAt),
      endAt: new Date(t.endAt),
      bodyType: t.bodyType,
      category: t.category,
    })),
  ];
}

/** Booking number of a trip: the quotation number, with `-<trip>` when it has several. */
export function tripBookingNumber(number: string, no: number, count: number): string {
  return count > 1 ? `${number}-${no}` : number;
}
