/**
 * Vehicle rows of a rate card: the built-in body types and categories
 * (types.ts) plus the ones Super Admin added on the card
 * (`rate_cards.data.customVehicles`). Pure module: no DB.
 *
 * Keys: a body type key (`van`, `coaster`) and a category key (`premium`)
 * are lowercase letters, digits and single hyphens. A rate row key is the
 * body type key, or `body_category` when the row has a category, so keys
 * never contain `_` themselves.
 */
import { z } from "zod";
import {
  BODY_CATEGORIES,
  BODY_TYPE_LABELS,
  BODY_TYPES,
  CATEGORY_LABELS,
  FUEL_TYPES,
  PricingInputError,
  RATE_KEYS,
  defaultFuelType,
  type BuiltInBodyType,
  type FuelType,
} from "./types";

export const ROW_KEY_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const rowKey = z.string().max(40).regex(ROW_KEY_RE, "Letters, digits and single hyphens only");
const rowLabel = z.string().trim().min(1, "Required").max(40, "40 characters at most");

export const customBodyTypeSchema = z.object({
  key: rowKey,
  label: rowLabel,
  /** Fuel priced when no specific vehicle is chosen. */
  defaultFuel: z.enum(FUEL_TYPES),
});

export const customCategorySchema = z.object({
  bodyType: rowKey,
  key: rowKey,
  label: rowLabel,
});

/** A built-in category renamed or removed on a card (its key stays). */
export const categoryEditSchema = z.object({
  bodyType: rowKey,
  key: rowKey,
  /** New name; missing = the built-in name. */
  label: rowLabel.optional(),
  /** Removed from this card: no rate row. */
  removed: z.boolean().optional(),
});

/** Vehicle rows added on a card. Missing on cards saved before rows could be added. */
export const customVehiclesSchema = z.object({
  bodyTypes: z.array(customBodyTypeSchema).max(30),
  categories: z.array(customCategorySchema).max(60),
  /** Built-in categories renamed or removed on this card. Missing = none. */
  categoryEdits: z.array(categoryEditSchema).max(30).optional(),
});

export type CustomBodyType = z.infer<typeof customBodyTypeSchema>;
export type CustomCategory = z.infer<typeof customCategorySchema>;
export type CategoryEdit = z.infer<typeof categoryEditSchema>;
export type CustomVehicles = z.infer<typeof customVehiclesSchema>;

export type CatalogCategory = { key: string; label: string; custom: boolean };
export type CatalogBody = {
  key: string;
  label: string;
  defaultFuel: FuelType;
  custom: boolean;
  categories: CatalogCategory[];
  /** Has a row without a category (body types that had no categories built in). */
  baseRow: boolean;
};
export type CatalogRow = { key: string; bodyType: string; category: string | null; label: string; custom: boolean };
export type VehicleCatalog = { bodies: CatalogBody[]; rows: CatalogRow[] };

/** Anything carrying a card's added rows (a whole rate card works). */
export type CatalogSource = { customVehicles?: CustomVehicles | null } | null | undefined;

export function rowKeyOf(bodyType: string, category: string | null): string {
  return category ? `${bodyType}_${category}` : bodyType;
}

/** `coaster-bus` → `Coaster Bus` (labels for keys no card knows any more). */
export function humanizeKey(key: string): string {
  return key
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

/** Lowercase key from a label: `Coaster Bus` → `coaster-bus`. */
export function slugKey(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export function vehicleCatalog(source?: CatalogSource): VehicleCatalog {
  const custom = source?.customVehicles ?? { bodyTypes: [], categories: [] };
  const customCats = (body: string): CatalogCategory[] =>
    custom.categories.filter((c) => c.bodyType === body).map((c) => ({ key: c.key, label: c.label, custom: true }));
  const editOf = (body: string, key: string) => custom.categoryEdits?.find((e) => e.bodyType === body && e.key === key);
  const builtInCats = (body: BuiltInBodyType): CatalogCategory[] =>
    BODY_CATEGORIES[body]
      .filter((c) => !editOf(body, c)?.removed)
      .map((c) => ({ key: c, label: editOf(body, c)?.label ?? CATEGORY_LABELS[c], custom: false }));

  const bodies: CatalogBody[] = [
    ...BODY_TYPES.map((b) => ({
      key: b,
      label: BODY_TYPE_LABELS[b],
      defaultFuel: defaultFuelType(b),
      custom: false,
      categories: [...builtInCats(b), ...customCats(b)],
      baseRow: BODY_CATEGORIES[b].length === 0,
    })),
    ...custom.bodyTypes.map((b) => ({
      key: b.key,
      label: b.label,
      defaultFuel: b.defaultFuel,
      custom: true,
      categories: customCats(b.key),
      baseRow: true,
    })),
  ];
  const byKey = new Map(bodies.map((b) => [b.key, b]));
  const row = (body: CatalogBody, cat: CatalogCategory | null, custom: boolean): CatalogRow => ({
    key: rowKeyOf(body.key, cat?.key ?? null),
    bodyType: body.key,
    category: cat?.key ?? null,
    label: cat ? `${body.label} ${cat.label}` : body.label,
    custom,
  });

  // Built-in rows keep their order; added categories follow their body type's last row.
  const rows: CatalogRow[] = [];
  const bodyOf = (k: string) => k.split("_")[0];
  RATE_KEYS.forEach((k, i) => {
    const body = byKey.get(bodyOf(k))!;
    const cat = k.includes("_") ? body.categories.find((c) => c.key === k.split("_")[1] && !c.custom) : null;
    // A built-in category removed on this card has no row.
    if (cat !== undefined) rows.push(row(body, cat, false));
    const lastOfBody = !RATE_KEYS.slice(i + 1).some((n) => bodyOf(n) === body.key);
    if (lastOfBody) for (const c of body.categories.filter((c) => c.custom)) rows.push(row(body, c, true));
  });
  for (const body of bodies.filter((b) => b.custom)) {
    rows.push(row(body, null, true));
    for (const c of body.categories) rows.push(row(body, c, true));
  }
  return { bodies, rows };
}

/** The built-in rows only (no card at hand). */
export const BUILT_IN_CATALOG: VehicleCatalog = vehicleCatalog(null);

export function findBody(catalog: VehicleCatalog, bodyType: string): CatalogBody | undefined {
  return catalog.bodies.find((b) => b.key === bodyType);
}

export function bodyTypeLabel(catalog: VehicleCatalog, bodyType: string): string {
  return findBody(catalog, bodyType)?.label ?? humanizeKey(bodyType);
}

export function categoryLabel(catalog: VehicleCatalog, bodyType: string, category: string): string {
  return findBody(catalog, bodyType)?.categories.find((c) => c.key === category)?.label ?? humanizeKey(category);
}

/** `Sedan Primo`, `Coaster`. */
export function vehicleRowLabel(catalog: VehicleCatalog, bodyType: string, category: string | null): string {
  const body = bodyTypeLabel(catalog, bodyType);
  return category ? `${body} ${categoryLabel(catalog, bodyType, category)}` : body;
}

/** Sort position of a body type (unknown and null last). */
export function bodyOrder(catalog: VehicleCatalog, bodyType: string | null): number {
  const i = bodyType ? catalog.bodies.findIndex((b) => b.key === bodyType) : -1;
  return i < 0 ? catalog.bodies.length : i;
}

/** Default fuel when no specific vehicle is chosen. */
export function defaultFuelFor(catalog: VehicleCatalog, bodyType: string): FuelType {
  return findBody(catalog, bodyType)?.defaultFuel ?? "gasoline";
}

/** Resolve the rate row for a body type + category. Throws on a bad combo. */
export function rateKeyFor(bodyType: string, category: string | null | undefined, source?: CatalogSource): string {
  const catalog = vehicleCatalog(source);
  const body = findBody(catalog, bodyType);
  if (!body) throw new PricingInputError(`The rate card has no "${humanizeKey(bodyType)}" body type.`);
  if (body.categories.length === 0) return body.key;
  if (category && body.categories.some((c) => c.key === category)) return rowKeyOf(body.key, category);
  if (!category && body.baseRow) return body.key;
  const names = [...(body.baseRow ? ["no category"] : []), ...body.categories.map((c) => c.label)];
  throw new PricingInputError(`${body.label} needs a category (${names.join(", ")}).`);
}

/** Whether a vehicle's body type + category has a rate row on the card. */
export function hasRateRow(catalog: VehicleCatalog, bodyType: string, category: string | null): boolean {
  const body = findBody(catalog, bodyType);
  if (!body) return false;
  if (body.categories.length === 0) return true;
  if (category) return body.categories.some((c) => c.key === category);
  return body.baseRow;
}

/** Check the added rows themselves (keys unique, categories on known body types). */
export function customVehicleIssues(custom: CustomVehicles): { path: (string | number)[]; message: string }[] {
  const issues: { path: (string | number)[]; message: string }[] = [];
  const builtIn = new Set<string>(BODY_TYPES);
  const labels = new Set(BODY_TYPES.map((b) => BODY_TYPE_LABELS[b].toLowerCase()));
  const keys = new Set<string>(BODY_TYPES);
  custom.bodyTypes.forEach((b, i) => {
    if (builtIn.has(b.key) || keys.has(b.key) || labels.has(b.label.toLowerCase())) {
      issues.push({ path: ["customVehicles", "bodyTypes", i, "label"], message: "A body type with this name already exists" });
    }
    keys.add(b.key);
    labels.add(b.label.toLowerCase());
  });
  const edits = custom.categoryEdits ?? [];
  const editOf = (body: string, key: string) => edits.find((e) => e.bodyType === body && e.key === key);
  const edited = new Set<string>();
  edits.forEach((e, i) => {
    const known =
      builtIn.has(e.bodyType) && (BODY_CATEGORIES[e.bodyType as BuiltInBodyType] as readonly string[]).includes(e.key);
    if (!known || edited.has(rowKeyOf(e.bodyType, e.key))) {
      issues.push({ path: ["customVehicles", "categoryEdits", i, "key"], message: "Not a built-in category" });
    }
    edited.add(rowKeyOf(e.bodyType, e.key));
  });

  // Category keys and names are unique per body type: renamed built-ins count, removed ones do not.
  const seen = new Map<string, Set<string>>();
  const namesOf = (body: string): Set<string> => {
    let set = seen.get(body);
    if (!set) {
      set = new Set();
      if (builtIn.has(body)) {
        for (const k of BODY_CATEGORIES[body as BuiltInBodyType]) {
          const edit = editOf(body, k);
          if (edit?.removed) continue;
          const name = (edit?.label ?? CATEGORY_LABELS[k]).toLowerCase();
          if (set.has(name)) {
            issues.push({
              path: ["customVehicles", "categoryEdits", edits.indexOf(edit!), "label"],
              message: "This body type already has that category",
            });
          }
          set.add(k);
          set.add(name);
        }
      }
      seen.set(body, set);
    }
    return set;
  };
  for (const b of BODY_TYPES) namesOf(b);
  custom.categories.forEach((c, i) => {
    if (!keys.has(c.bodyType)) {
      issues.push({ path: ["customVehicles", "categories", i, "bodyType"], message: "Unknown body type" });
      return;
    }
    const set = namesOf(c.bodyType);
    if (set.has(c.key) || set.has(c.label.toLowerCase())) {
      issues.push({ path: ["customVehicles", "categories", i, "label"], message: "This body type already has that category" });
    }
    set.add(c.key);
    set.add(c.label.toLowerCase());
  });

  // A body type without a no-category row keeps at least one category.
  for (const body of vehicleCatalog({ customVehicles: custom }).bodies) {
    if (!body.baseRow && body.categories.length === 0) {
      issues.push({ path: ["customVehicles", "categoryEdits"], message: `${body.label} needs at least one category` });
    }
  }
  return issues;
}

/** A body type key in input (built-in or added); whether the card has it is checked when pricing or saving. */
export const bodyTypeKeySchema = z.string({ error: "Pick a body type" }).max(40).regex(ROW_KEY_RE, "Pick a body type");
/** A category key in input. */
export const categoryKeySchema = z.string().max(40).regex(ROW_KEY_RE, "Pick a category");

/** Why a vehicle's body type + category cannot be saved with this card, or null when it can. */
export function vehicleRowIssue(
  catalog: VehicleCatalog,
  bodyType: string | null,
  category: string | null,
): { field: "bodyType" | "category"; message: string } | null {
  if (!bodyType) return category ? { field: "category", message: "Pick a body type first" } : null;
  const body = findBody(catalog, bodyType);
  if (!body) return { field: "bodyType", message: "The active rate card has no such body type" };
  if (category && !body.categories.some((c) => c.key === category)) {
    return { field: "category", message: "This body type has no such category" };
  }
  return null;
}
