/**
 * Shared pricing types and enums (docs/reference/pricing.md §1).
 * Pure module: no DB, no server-only imports. Money is integer centavos.
 */

/** Built-in body types. A rate card can add more (catalog.ts). */
export const BODY_TYPES = ["compact", "sedan", "wagon", "mpv", "suv", "pickup", "van"] as const;
export type BuiltInBodyType = (typeof BODY_TYPES)[number];
/** A built-in body type key, or one added on a rate card. */
export type BodyType = string;

/** Built-in categories. A rate card can add more per body type (catalog.ts). */
export const CATEGORIES = ["budgetmile", "primo", "premium"] as const;
export type BuiltInCategory = (typeof CATEGORIES)[number];
/** A built-in category key, or one added on a rate card. */
export type Category = string;

/** Which built-in categories each built-in body type has. Empty = one standard rate. */
export const BODY_CATEGORIES: Record<BuiltInBodyType, readonly BuiltInCategory[]> = {
  compact: [],
  sedan: ["budgetmile", "primo", "premium"],
  wagon: [],
  mpv: ["budgetmile", "primo"],
  suv: ["budgetmile", "primo"],
  pickup: [],
  van: [],
};

/** Built-in rate rows: a body type, plus its category when it has categories. */
export const RATE_KEYS = [
  "sedan_budgetmile",
  "sedan_primo",
  "sedan_premium",
  "mpv_budgetmile",
  "mpv_primo",
  "suv_budgetmile",
  "suv_primo",
  "compact",
  "wagon",
  "pickup",
  "van",
] as const;
export type BuiltInRateKey = (typeof RATE_KEYS)[number];
/** A rate row key: `sedan_primo`, `compact`, or one added on a rate card. */
export type RateKey = string;

export const FUEL_TYPES = ["gasoline", "premium", "diesel"] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

export const PAYMENT_METHODS = ["cash", "gcash", "paymaya", "card", "bank"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * The card terminal fee rate a result was priced with, e.g. "3.5%". Results
 * priced before the rate moved to Settings carry no rate; they used 3.5%.
 */
export function terminalFeePct(inputs: { terminalFeeBps?: number }): string {
  return `${(inputs.terminalFeeBps ?? 350) / 100}%`;
}

export const SERVICE_AREAS = ["mindanao", "davao_region", "within_davao_city"] as const;
export type ServiceArea = (typeof SERVICE_AREAS)[number];

export const BODY_TYPE_LABELS: Record<BuiltInBodyType, string> = {
  compact: "Compact",
  sedan: "Sedan",
  wagon: "Wagon",
  mpv: "MPV",
  suv: "SUV",
  pickup: "Pick-up",
  van: "Van",
};

export const CATEGORY_LABELS: Record<BuiltInCategory, string> = {
  budgetmile: "Budgetmile",
  primo: "Primo",
  premium: "Premium",
};

export const RATE_KEY_LABELS: Record<BuiltInRateKey, string> = {
  sedan_budgetmile: "Sedan Budgetmile",
  sedan_primo: "Sedan Primo",
  sedan_premium: "Sedan Premium",
  mpv_budgetmile: "MPV Budgetmile",
  mpv_primo: "MPV Primo",
  suv_budgetmile: "SUV Budgetmile",
  suv_primo: "SUV Primo",
  compact: "Compact",
  wagon: "Wagon",
  pickup: "Pick-up",
  van: "Van",
};

export const SERVICE_AREA_LABELS: Record<ServiceArea, string> = {
  mindanao: "Mindanao",
  davao_region: "Davao Region",
  within_davao_city: "Within Davao City",
};

/** Default fuel of a built-in body type when no specific vehicle is chosen (§1). Any row: catalog.ts `defaultFuelFor`. */
export function defaultFuelType(bodyType: BuiltInBodyType): FuelType {
  return bodyType === "suv" || bodyType === "pickup" || bodyType === "van" ? "diesel" : "gasoline";
}

/** One priced line. `amount` is signed centavos (discounts are negative). */
export type PriceLine = {
  code: string;
  label: string;
  remark: string;
  amount: number;
};

export type PricingContext = {
  /** Holiday dates `YYYY-MM-DD` (Asia/Manila). */
  holidays: readonly string[];
};

/** Invalid input combination (shown to the user, not a crash). */
export class PricingInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PricingInputError";
  }
}

export const SERVICES = ["self_drive", "with_driver"] as const;
export type Service = (typeof SERVICES)[number];
export const SERVICE_LABELS: Record<Service, string> = {
  self_drive: "Self-Drive",
  with_driver: "With Driver",
};
