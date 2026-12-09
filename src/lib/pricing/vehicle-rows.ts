/**
 * Add or remove a vehicle row on a rate card being edited (pure; the editor
 * calls these, the zod schema checks the result when saving).
 *
 * - A category on a body type adds one row to each table keyed by rate row
 *   (daily rates, additional hours).
 * - A body type adds a row to every vehicle table (its own row, no category).
 * - Only rows added on a card can be removed; built-in rows stay.
 */
import { BODY_TABLES, ROW_TABLES, type RateCardData } from "./rate-card";
import {
  findBody,
  rowKeyOf,
  slugKey,
  vehicleCatalog,
  type CustomVehicles,
} from "./catalog";
import { SERVICE_AREAS, type FuelType } from "./types";

export type NewVehicleRow =
  | { kind: "category"; bodyType: string; label: string; copyFrom: string | null }
  | { kind: "body"; label: string; defaultFuel: FuelType; copyFrom: string | null };

type Rec = Record<string, unknown>;

/** Empty values (blank inputs) for a new row in each table. */
const BLANK: Record<string, () => unknown> = {
  vehicleClasses: () => ({ kmPerLiter: null, carwash: null, cdwPerDay: null, excessPerKm: null }),
  "selfDrive.hourlyExtension": () => null,
  "withDriver.longTerm": () => Object.fromEntries(SERVICE_AREAS.map((a) => [a, { d30: null, d15to29: null }])),
  "withDriver.excessHourRates": () => ({ rentersFuel: null, allIn: null }),
  "withDriver.unused.pickupDropoffRate": () => null,
  "selfDrive.daily": () => ({ h24: null, h12: null, h8: null }),
  "selfDrive.additionalHours": () => ({ h8: null, h12: null }),
  "withDriver.daily": () => ({ h24: null, h12: null, h10: null, h8: null }),
  "withDriver.additionalHoursCar": () => ({ h8: null, h12: null }),
};

/** Deep copy of the card with `fn` applied to each named table (a fresh object per level on the path). */
function editTables(data: RateCardData, tables: readonly string[], fn: (rec: Rec, table: string) => void): RateCardData {
  const out = structuredClone(data) as unknown as Rec;
  for (const table of tables) {
    const rec = table.split(".").reduce<Rec>((o, k) => o[k] as Rec, out);
    fn(rec, table);
  }
  return out as unknown as RateCardData;
}

function customOf(data: RateCardData): CustomVehicles {
  return structuredClone(data.customVehicles ?? { bodyTypes: [], categories: [] });
}

function bodyOfRow(rowKey: string): string {
  return rowKey.split("_")[0];
}

/** The card with the new row, or the reason it cannot be added. */
export function addVehicleRow(data: RateCardData, row: NewVehicleRow): { data: RateCardData } | { error: string } {
  const label = row.label.trim().replace(/\s+/g, " ");
  const key = slugKey(label);
  if (!label || !key) return { error: "Enter a name with at least one letter or digit." };
  if (label.length > 40) return { error: "Keep the name to 40 characters." };
  const catalog = vehicleCatalog(data);
  const copy = row.copyFrom && catalog.rows.some((r) => r.key === row.copyFrom) ? row.copyFrom : null;
  const custom = customOf(data);

  if (row.kind === "category") {
    const body = findBody(catalog, row.bodyType);
    if (!body) return { error: "Pick a body type." };
    if (body.categories.some((c) => c.key === key || c.label.toLowerCase() === label.toLowerCase())) {
      return { error: `${body.label} already has a "${label}" category.` };
    }
    custom.categories.push({ bodyType: body.key, key, label });
    const newKey = rowKeyOf(body.key, key);
    const next = editTables(data, ROW_TABLES, (rec, table) => {
      rec[newKey] = copy ? structuredClone(rec[copy]) : BLANK[table]();
    });
    return { data: { ...next, customVehicles: custom } };
  }

  if (catalog.bodies.some((b) => b.key === key || b.label.toLowerCase() === label.toLowerCase())) {
    return { error: `There is already a "${label}" body type.` };
  }
  custom.bodyTypes.push({ key, label, defaultFuel: row.defaultFuel });
  let next = editTables(data, BODY_TABLES, (rec, table) => {
    rec[key] = copy ? structuredClone(rec[bodyOfRow(copy)]) : BLANK[table]();
  });
  next = editTables(next, ROW_TABLES, (rec, table) => {
    rec[key] = copy ? structuredClone(rec[copy]) : BLANK[table]();
  });
  return { data: { ...next, customVehicles: custom } };
}

/**
 * The card without an added row: a category, or (category null) a whole
 * added body type with its categories. Built-in rows cannot be removed.
 */
export function removeVehicleRow(
  data: RateCardData,
  bodyType: string,
  category: string | null,
): { data: RateCardData } | { error: string } {
  const body = findBody(vehicleCatalog(data), bodyType);
  if (!body) return { error: "No such body type on this card." };
  const custom = customOf(data);

  if (category) {
    const cat = body.categories.find((c) => c.key === category);
    if (!cat) return { error: "No such category on this card." };
    if (!cat.custom) return { error: "Built-in rows cannot be removed." };
    custom.categories = custom.categories.filter((c) => !(c.bodyType === bodyType && c.key === category));
    const gone = rowKeyOf(bodyType, category);
    const next = editTables(data, ROW_TABLES, (rec) => void delete rec[gone]);
    return { data: { ...next, customVehicles: custom } };
  }

  if (!body.custom) return { error: "Built-in body types cannot be removed." };
  const rows = [bodyType, ...body.categories.map((c) => rowKeyOf(bodyType, c.key))];
  custom.bodyTypes = custom.bodyTypes.filter((b) => b.key !== bodyType);
  custom.categories = custom.categories.filter((c) => c.bodyType !== bodyType);
  let next = editTables(data, BODY_TABLES, (rec) => void delete rec[bodyType]);
  next = editTables(next, ROW_TABLES, (rec) => {
    for (const r of rows) delete rec[r];
  });
  return { data: { ...next, customVehicles: custom } };
}
