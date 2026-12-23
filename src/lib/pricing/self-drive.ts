/**
 * Self-Drive pricing (docs/reference/pricing.md §2). Pure: no DB access.
 */
import {
  excessMileage,
  fuelCost,
  fuelPriceFor,
  fuelRemark,
  line,
  parseInput,
  sum,
  terminalFee,
  timesRemark,
} from "./common";
import { selfDriveInputSchema, type SelfDriveInput, type SelfDriveParsed } from "./inputs";
import { applyBps, mulDiv, remarkNumber, remarkPesos } from "./math";
import { rewardsLines, type RewardsRedemption } from "./rewards";
import type { RateCardData } from "./rate-card";
import { addOnLines } from "./add-ons";
import { bodyTypeLabel, rateKeyFor, vehicleCatalog } from "./catalog";
import { blockTiersOf, hourTiersOf, tierKey } from "./hour-tiers";
import { PricingInputError, type PriceLine, type PricingContext } from "./types";

/** Expanded withholding tax a client deducts on a Self-Drive rental (5%). */
export const SD_WITHHOLDING_TAX_BPS = 500;
/** A custom monthly rate covers this many days; other lengths are pro-rated by day. */
export const CUSTOM_MONTH_DAYS = 30;

export type SelfDrivePayable = {
  terminalFees: { rental: number; reservation: number; deposit: number };
  reservationFee: number;
  deliveryFee: number;
  deposit: number;
  /** Reservation fee (+ its terminal fee) + delivery fee, collected today. */
  dueToday: number;
  /** Rental payable (after withholding tax) + deposit + terminal fees. */
  totalContractValue: number;
  /** Total contract value − due today. */
  balanceOnRelease: number;
};

export type SelfDriveResult = {
  service: "self_drive";
  inputs: SelfDriveParsed;
  lines: PriceLine[];
  subtotal: number;
  discounts: PriceLine[];
  /** Rental total = subtotal + discounts (negative) + mark-up. */
  total: number;
  /** Mark-up % of the rental total before mark-up; staff only (`foldSelfDriveForClient`). */
  markup: number;
  /** Rental total × 5% when the client withholds tax; 0 otherwise. */
  withholdingTax: number;
  /** Rental total − withholding tax. */
  rentalPayable: number;
  /** What the rate card would charge for the rental line; null without a custom rate. Staff only. */
  standardRental: number | null;
  payable: SelfDrivePayable;
  /** Points redemption (pricing.md §4); deducted when the booking is confirmed. */
  rewards: RewardsRedemption | null;
  warnings: string[];
};

export function priceSelfDrive(
  rawInput: SelfDriveInput,
  card: RateCardData,
  // Self-Drive has no holiday rule yet; ctx is part of the shared signature (PLAN §6.3).
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _ctx: PricingContext = { holidays: [] },
): SelfDriveResult {
  const input = parseInput(selfDriveInputSchema, rawInput);
  const sd = card.selfDrive;
  // Resolve the row first: an unknown body type or category is a PricingInputError.
  const key = rateKeyFor(input.bodyType, input.category, card);
  const cls = card.vehicleClasses[input.bodyType];
  const days = input.days;
  const warnings: string[] = [];
  const lines: PriceLine[] = [];
  if (!hourTiersOf(card, "selfDrive").includes(input.hoursTier)) {
    throw new PricingInputError(`The rate card has no ${input.hoursTier}h Self-Drive rate.`);
  }
  if (input.additionalHoursBlock && !blockTiersOf(card, "selfDrive").includes(input.additionalHoursBlock)) {
    throw new PricingInputError(`The rate card has no ${input.additionalHoursBlock}h additional-hours block.`);
  }
  const tier = tierKey(input.hoursTier);

  // 1. Rental rate
  const baseRate = sd.daily[key][tier];
  const custom = input.customRate;
  if (custom !== null) {
    if (custom === 0) throw new PricingInputError("Enter the custom rental rate.");
    if (input.customRatePer === "month") {
      const amount = mulDiv([custom, days], [CUSTOM_MONTH_DAYS]);
      lines.push(
        line("rental", "Rental rate", amount, `${remarkPesos(custom)} per month ÷ ${CUSTOM_MONTH_DAYS} × ${remarkNumber(days)} days = ${remarkPesos(amount)}`),
      );
    } else {
      lines.push(line("rental", "Rental rate", custom * days, timesRemark(custom, days, custom * days)));
    }
    if (input.sevenDayDiscount) warnings.push("7-day discount not applied: the rental rate is custom.");
    if (input.promo !== "none") warnings.push("Promo not applied: the rental rate is custom.");
    if (!input.clientIsRepeat) warnings.push("New client discount not applied: the rental rate is custom.");
  } else if (input.promo === "CITY_SAVER" || input.promo === "CITY_SAVER_PLUS") {
    const flat = input.promo === "CITY_SAVER" ? sd.promos.citySaver : sd.promos.citySaverPlus;
    const name = input.promo === "CITY_SAVER" ? "City Saver" : "City Saver Plus";
    lines.push(line("rental", "Rental rate", flat, `${name} flat rate = ${remarkPesos(flat)}`));
    if (input.sevenDayDiscount) warnings.push(`7-day discount not applied: ${name} is a flat rate.`);
  } else {
    let rate = baseRate;
    if (input.sevenDayDiscount) {
      if (days >= sd.sevenDayMinDays) rate = Math.max(0, baseRate - sd.sevenDayDiscountPerDay);
      else warnings.push(`7-day discount needs ${sd.sevenDayMinDays}+ days; not applied.`);
    }
    lines.push(line("rental", "Rental rate", rate * days, timesRemark(rate, days, rate * days)));
  }
  const rentalLine = lines[0].amount;

  // 2. Additional hours block
  if (input.additionalHoursBlock) {
    const amount = sd.additionalHours[key][tierKey(input.additionalHoursBlock)];
    lines.push(
      line("additional_hours", `Additional hours (${input.additionalHoursBlock}h)`, amount, `${input.additionalHoursBlock}h block = ${remarkPesos(amount)}`),
    );
  }

  // 3. CDW: per day, plus one more day for an additional-hours block
  if (input.withCdw) {
    const cdwDays = days + (input.additionalHoursBlock ? 1 : 0);
    const amount = cls.cdwPerDay * cdwDays;
    lines.push(line("cdw", "CDW", amount, timesRemark(cls.cdwPerDay, cdwDays, amount)));
  }

  // 4. Carwash, once
  lines.push(line("carwash", "Carwash", cls.carwash, `${bodyTypeLabel(vehicleCatalog(card), input.bodyType)} carwash`));

  // 5. Delivery / pick-up as typed
  if (input.deliveryFee > 0) lines.push(line("delivery_fee", "Delivery fee", input.deliveryFee));
  if (input.pickupFee > 0) lines.push(line("pickup_fee", "Pick-up fee", input.pickupFee));

  // 6. OT premium, once (PLAN Q10)
  if (input.otPremiumSlot !== "none") {
    const amount = input.otPremiumSlot === "evening" ? sd.otPremium.evening : sd.otPremium.overnight;
    const slot = input.otPremiumSlot === "evening" ? "7:01 PM – 1:00 AM" : "1:01 AM – 6:00 AM";
    lines.push(line("ot_premium", "OT premium", amount, slot));
  }

  // 7. Beyond operating hours
  if (input.beyondOperatingHours) {
    const amount = sd.beyondOperatingHoursPerDay * days;
    lines.push(
      line("beyond_hours", "Beyond operating hours", amount, timesRemark(sd.beyondOperatingHoursPerDay, days, amount)),
    );
  }

  // 8. Hourly extension
  if (input.extensionHours > 0) {
    const rate = sd.hourlyExtension[input.bodyType];
    const amount = rate * input.extensionHours;
    lines.push(line("extension", "Hourly extension", amount, timesRemark(rate, input.extensionHours, amount)));
  }

  // 9. Fuel (PLAN Q2: behind includeFuel)
  if (input.includeFuel && input.oneWayDistanceKm > 0) {
    const { price } = fuelPriceFor(card, input.bodyType, input.fuelType, input.fuelPrices);
    const amount = fuelCost(input.oneWayDistanceKm, 20, cls.kmPerLiter, price);
    if (amount > 0) {
      lines.push(line("fuel", "Fuel", amount, fuelRemark(input.oneWayDistanceKm, 20, cls.kmPerLiter, price)));
    }
  }

  // 10. Excess mileage (fix B3: allowance × days)
  const excess = excessMileage(card, input.oneWayDistanceKm, days, cls.excessPerKm);
  if (excess.amount > 0) {
    lines.push(
      line(
        "excess_km",
        "Excess mileage",
        excess.amount,
        `${remarkNumber(excess.km)} km × ₱${remarkPesos(cls.excessPerKm)}`,
      ),
    );
  }

  // 11. Add-on fees ticked on the quotation, per booking
  const addOns = addOnLines(card, "selfDrive", input.addOns);
  lines.push(...addOns.lines);
  warnings.push(...addOns.warnings);

  const subtotal = sum(lines);

  // Discounts (negative lines)
  const discounts: PriceLine[] = [];
  if (custom === null && input.promo === "APRIL_TIERED") {
    const p = sd.promos.aprilTiered;
    const bps = days >= p.longFromDays ? p.longBps : p.shortBps;
    const amount = applyBps(rentalLine, bps);
    discounts.push(line("promo_april", "April promo", -amount, `${bps / 100}% of ${remarkPesos(rentalLine)}`));
  }
  if (custom === null && !input.clientIsRepeat) {
    const amount = applyBps(rentalLine, sd.newClientDiscountBps);
    discounts.push(
      line("new_client", "New client discount", -amount, `${sd.newClientDiscountBps / 100}% of ${remarkPesos(rentalLine)}`),
    );
  }

  if (input.discount > 0) discounts.push(line("discount", "Discount", -input.discount));

  let total = subtotal + sum(discounts);
  if (total < 0) {
    warnings.push("Discounts exceed the subtotal; total set to ₱0.00.");
    total = 0;
  }

  // Rewards (pricing.md §4): never below ₱0.
  const rw = rewardsLines(card, input.bodyType, input, total);
  if (rw.line) lines.push(rw.line);
  if (rw.discount) {
    discounts.push(rw.discount);
    total += rw.discount.amount;
  }
  warnings.push(...rw.warnings);

  // Mark-up, then 5% withholding tax on the marked-up rental total (pricing.md §2.3).
  const markup = applyBps(total, input.markupBps);
  total += markup;
  const withholdingTax = input.withholdingTax ? applyBps(total, SD_WITHHOLDING_TAX_BPS) : 0;
  const rentalPayable = total - withholdingTax;

  // Payable block
  const m = input.paymentMethods;
  const terminalFees = {
    rental: terminalFee(input.terminalFeeBps, total, m.rental),
    reservation: terminalFee(input.terminalFeeBps, input.reservationFee, m.reservation),
    deposit: terminalFee(input.terminalFeeBps, input.deposit, m.deposit),
  };
  const totalContractValue =
    rentalPayable + input.deposit + terminalFees.rental + terminalFees.reservation + terminalFees.deposit;
  const dueToday = input.reservationFee + terminalFees.reservation + input.deliveryFee;

  return {
    service: "self_drive",
    inputs: input,
    lines,
    subtotal,
    discounts,
    total,
    markup,
    withholdingTax,
    rentalPayable,
    standardRental: custom === null ? null : baseRate * days,
    payable: {
      terminalFees,
      reservationFee: input.reservationFee,
      deliveryFee: input.deliveryFee,
      deposit: input.deposit,
      dueToday,
      totalContractValue,
      balanceOnRelease: totalContractValue - dueToday,
    },
    rewards: rw.redemption,
    warnings,
  };
}

/**
 * The client never sees the mark-up or the standard rate: the mark-up is
 * folded into the rental line and the subtotal (remark cleared, and "5% of
 * <amount>" remarks lose the amount, which would give it away). The rental
 * total already includes it. Idempotent.
 */
export function foldSelfDriveForClient(r: SelfDriveResult): SelfDriveResult {
  if (!r.markup) return r.standardRental === null ? r : { ...r, standardRental: null };
  const m = r.markup;
  return {
    ...r,
    lines: r.lines.map((l) => (l.code === "rental" ? { ...l, amount: l.amount + m, remark: "" } : l)),
    discounts: r.discounts.map((d) => ({ ...d, remark: d.remark.replace(/% of .*$/, "%") })),
    subtotal: r.subtotal + m,
    markup: 0,
    standardRental: null,
  };
}
