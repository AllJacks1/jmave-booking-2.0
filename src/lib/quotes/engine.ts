/**
 * Quotation form → pricing engine. Pure (no DB): the caller loads the rate
 * card, holidays, client and vehicle. All price math stays in the engine;
 * this module only maps form fields to engine inputs.
 */
import {
  findBody,
  hourTiersOf,
  otSlotFor,
  priceSelfDrive,
  priceWithDriver,
  selfDriveSchedule,
  vehicleCatalog,
  withDriverWindow,
  type BodyType,
  type Category,
  type FuelType,
  type OtSlot,
  type RateCardData,
  type RewardsRedemption,
  type SelfDriveInput,
  type SelfDriveResult,
  type WithDriverInput,
  type WithDriverResult,
} from "@/lib/pricing";
import { manilaToUtc } from "@/lib/time";
import type { TripForm } from "./schema";

export type QuoteContext = {
  card: RateCardData;
  holidays: readonly string[];
  client: { firstRentalAt: Date | string | null; clientType: "individual" | "corporate" } | null;
  vehicle: { bodyType: BodyType | null; fuelType: FuelType | null } | null;
  /** Card terminal fee from Settings in basis points; 0 or missing = not charged. */
  terminalFeeBps?: number;
};

export type QuoteResult = SelfDriveResult | WithDriverResult;

/**
 * Self-Drive results saved before custom pricing (2026-12-23) have no mark-up,
 * withholding tax or custom rate: fill in "none".
 *
 * Stored With Driver results saved before 2026-12-02 carry `corporateMarkup`
 * and no withholding tax. Fill the current fields so old snapshots render
 * and convert unchanged. Use on `quotations.result` read from the DB.
 */
export function upgradeStoredResult(stored: unknown): QuoteResult {
  const r = stored as QuoteResult & { corporateMarkup?: number };
  if (typeof r.markup === "number") return r;
  if (r.service === "self_drive") {
    const old = r as SelfDriveResult;
    return {
      ...old,
      inputs: { ...old.inputs, customRate: null, customRatePer: "day", discount: 0, markupBps: 0, withholdingTax: false },
      markup: 0,
      withholdingTax: 0,
      rentalPayable: old.total,
      standardRental: null,
    };
  }
  const { corporateMarkup, ...rest } = r;
  const { corporateMarkupBps, ...inputs } = r.inputs as WithDriverResult["inputs"] & { corporateMarkupBps?: number };
  return {
    ...rest,
    inputs: { ...inputs, markupBps: inputs.markupBps ?? corporateMarkupBps ?? 0, withholdingTax: false },
    markup: corporateMarkup ?? 0,
    withholdingTax: 0,
    amountPayable: r.grandTotal,
  };
}

export type PricedQuote = {
  result: QuoteResult;
  startAt: Date;
  endAt: Date;
  bodyType: BodyType;
  category: Category | null;
  /** Self-Drive schedule actually priced (auto or manual). */
  schedule: { days: number; hoursTier: number; additionalHoursBlock: number | null; otSlot: OtSlot } | null;
  clientIsRepeat: boolean;
  /** Self-Drive rental total; With Driver grand total. Stored as `total_centavos`. */
  total: number;
};

export function resolveIsRepeat(form: Pick<TripForm, "repeat">, client: QuoteContext["client"]): boolean {
  if (form.repeat === "repeat") return true;
  if (form.repeat === "new") return false;
  return client ? client.firstRentalAt !== null : false;
}

/** Body type from the vehicle (else the form); the category only when the card gives that body type categories. */
export function resolveBody(form: Pick<TripForm, "bodyType" | "category">, vehicle: QuoteContext["vehicle"], card: RateCardData) {
  const bodyType = vehicle?.bodyType ?? form.bodyType;
  const body = findBody(vehicleCatalog(card), bodyType);
  const category = body && body.categories.length === 0 ? null : form.category;
  return { bodyType, category };
}

/** Rewards fields (the quotation service clears them on quick quotations). */
function rewardsInput(form: TripForm) {
  return { rewardsMode: form.rewardsMode, rewardsPoints: form.rewardsPoints, rewardsHours: form.rewardsHours };
}

/** Redemption of a stored result (results saved before Phase 3 have none). */
export function redemptionOf(result: QuoteResult | null | undefined): RewardsRedemption | null {
  return result?.rewards ?? null;
}

/** Reservation fee asked on the quotation: 0 when switched off. */
export function reservationFeeOf(form: Pick<TripForm, "withReservationFee" | "reservationFee">): number {
  return form.withReservationFee ? form.reservationFee : 0;
}

/** Price a form. Throws `PricingInputError` for input the engine rejects. */
export function priceQuote(form: TripForm, ctx: QuoteContext): PricedQuote {
  const { bodyType, category } = resolveBody(form, ctx.vehicle, ctx.card);
  const fuelType = ctx.vehicle?.fuelType ?? null;
  const clientIsRepeat = resolveIsRepeat(form, ctx.client);
  const pricingCtx = { holidays: ctx.holidays };

  if (form.service === "self_drive") {
    const startAt = manilaToUtc(form.startDate, form.startTime);
    const endAt = manilaToUtc(form.endDate, form.endTime);
    const auto = selfDriveSchedule(startAt, endAt, hourTiersOf(ctx.card, "selfDrive"));
    const sched =
      form.scheduleMode === "auto"
        ? auto
        : { days: form.days, hoursTier: form.hoursTier, additionalHoursBlock: form.additionalHoursBlock };
    const otSlot = form.otPremiumSlot === "auto" ? otSlotFor(startAt, endAt) : form.otPremiumSlot;
    const input: SelfDriveInput = {
      bodyType,
      category,
      fuelType,
      hoursTier: sched.hoursTier,
      days: sched.days,
      additionalHoursBlock: sched.additionalHoursBlock,
      extensionHours: form.extensionHours,
      beyondOperatingHours: form.beyondOperatingHours,
      otPremiumSlot: otSlot,
      withCdw: form.withCdw,
      sevenDayDiscount: form.sevenDayDiscount,
      promo: form.promo,
      customRate: form.customRateOn ? form.customRate : null,
      customRatePer: form.customRatePer,
      discount: form.sdDiscount,
      markupBps: form.sdMarkupOn ? Math.round(form.sdMarkupPct * 100) : 0,
      withholdingTax: form.sdWithholdingTax,
      clientIsRepeat,
      deliveryFee: form.deliveryFee,
      pickupFee: form.pickupFee,
      oneWayDistanceKm: form.oneWayDistanceKm,
      includeFuel: form.includeFuel,
      fuelPrices: form.fuelPrices,
      reservationFee: reservationFeeOf(form),
      deposit: form.deposit,
      paymentMethods: { rental: form.rentalMethod, reservation: form.reservationMethod, deposit: form.depositMethod },
      terminalFeeBps: ctx.terminalFeeBps ?? 0,
      addOns: form.sdAddOns,
      ...rewardsInput(form),
    };
    const result = priceSelfDrive(input, ctx.card, pricingCtx);
    return {
      result,
      startAt,
      endAt,
      bodyType,
      category,
      schedule: { ...sched, otSlot },
      clientIsRepeat,
      total: result.total,
    };
  }

  const w = withDriverWindow(form.startDate, form.startTime, form.endTime, form.wdDays);
  const clientType = form.clientType === "auto" ? (ctx.client?.clientType ?? "individual") : form.clientType;
  const input: WithDriverInput = {
    bodyType,
    category,
    fuelType,
    startAt: w.startAt.toISOString(),
    endAt: w.firstDayEndAt.toISOString(),
    days: form.wdDays,
    oneWayDistanceKm: form.oneWayDistanceKm,
    pricingBasis: form.pricingBasis,
    additionalHoursBlock: form.wdAdditionalHoursBlock,
    package: form.package,
    drivingTerm: form.drivingTerm,
    driverRateMode: form.driverRateMode,
    event: form.event,
    clientType,
    markupBps: form.markupOn ? Math.round(form.markupPct * 100) : 0,
    withholdingTax: form.withholdingTax,
    serviceArea: form.serviceArea,
    mealPerDay: form.mealPerDay,
    mealAuto: form.mealMode === "auto",
    accommodationPerDay: form.accommodationPerDay,
    fuelPrices: form.fuelPrices,
    reservationFee: reservationFeeOf(form),
    discount: form.discount,
    paymentMethods: { rental: form.rentalMethod, reservation: form.reservationMethod },
    terminalFeeBps: ctx.terminalFeeBps ?? 0,
    addOns: form.wdAddOns,
    ...rewardsInput(form),
  };
  const result = priceWithDriver(input, ctx.card, pricingCtx);
  return {
    result,
    startAt: w.startAt,
    endAt: w.endAt,
    bodyType,
    category,
    schedule: null,
    clientIsRepeat,
    total: result.grandTotal,
  };
}

/**
 * Price every trip of a combined quotation (forms from `tripForms`). An error
 * names its trip. A car named on an old quotation belongs to trip 1 only.
 */
export function priceTrips(forms: readonly TripForm[], ctx: QuoteContext): PricedQuote[] {
  return forms.map((f, i) => {
    try {
      return priceQuote(f, i === 0 ? ctx : { ...ctx, vehicle: null });
    } catch (e) {
      if (forms.length > 1 && e instanceof Error) e.message = `Trip ${i + 1}: ${e.message}`;
      throw e;
    }
  });
}
