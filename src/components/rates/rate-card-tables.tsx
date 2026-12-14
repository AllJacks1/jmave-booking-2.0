"use client";

import { PencilIcon, PlusIcon, Trash2Icon, TriangleAlertIcon, XIcon } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatValue, fromInput, getPath, toInput } from "@/lib/pricing/paths";
import type { RateCardData } from "@/lib/pricing/rate-card";
import { addOnsOf, isAddedBand, type AddOnService } from "@/lib/pricing/add-ons";
import { vehicleCatalog, type CatalogBody, type CatalogRow } from "@/lib/pricing/catalog";
import { blockTiersOf, FULL_DAY_HOURS, hourTiersOf, tierKey, type TierService } from "@/lib/pricing/hour-tiers";
import { SERVICE_AREA_LABELS, SERVICE_AREAS } from "@/lib/pricing/types";

type Props = {
  data: RateCardData;
  /** Editing: called with the path and the new stored value (null = blank). */
  onChange?: (path: string, value: number | null) => void;
  /** Highlight cells that differ from this card. */
  compareTo?: RateCardData;
  /** Validation errors keyed by path (`[0]` form). */
  errors?: Record<string, string>;
  /** Editing: open the add-vehicle-row dialog (button under each vehicle table); a body type preselects it. */
  onAddRow?: (bodyType?: string) => void;
  /** Editing: remove a category row (built-in or added), or (category null) a whole added body type. */
  onRemoveRow?: (bodyType: string, category: string | null) => void;
  /** Editing: open the rename dialog for a category. */
  onRenameCategory?: (bodyType: string, category: string) => void;
  /** Vehicles using each body type / rate row: a row in use cannot be removed. */
  usage?: { bodies: Record<string, number>; rows: Record<string, number> };
  /** Editing: open the add-hour-tier dialog for a service. */
  onAddTier?: (service: TierService) => void;
  /** Editing: remove an hour tier (not 24h) and its prices. */
  onRemoveTier?: (service: TierService, hours: number) => void;
  /** Editing: open the add-fee dialog for a service's rules table. */
  onAddFee?: (service: AddOnService) => void;
  /** Editing: remove an add-on fee. */
  onRemoveFee?: (service: AddOnService, key: string) => void;
  /** Editing: open the add-band dialog (driver-fee table). */
  onAddBand?: () => void;
  /** Editing: remove a band added on the card. */
  onRemoveBand?: (index: number) => void;
};

/** The rate card as readable tables (same layout as pricing.md). */
const CardContext = createContext<Props | null>(null);

/** One value cell: text, or an input when editing; highlighted when it differs. */
function V({ path, suffix }: { path: string; suffix?: string }) {
  const { data, onChange, compareTo, errors } = useContext(CardContext)!;
  const value = getPath(data, path);
  const before = compareTo ? getPath(compareTo, path) : undefined;
  const changed = compareTo !== undefined && before !== value;
  const error = errors?.[path];
  if (onChange) {
    return (
      <div className="flex flex-col gap-0.5">
        <input
          key={path}
          aria-label={path}
          inputMode="decimal"
          className={`h-8 w-24 rounded-md border bg-background px-2 text-right text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring ${error ? "border-destructive" : ""} ${changed ? "bg-brand-soft" : ""}`}
          defaultValue={toInput(path, value)}
          onChange={(e) => onChange(path, fromInput(path, e.target.value))}
        />
        {error ? <span className="max-w-24 text-xs text-destructive">{error}</span> : null}
      </div>
    );
  }
  return (
    <span
      className={`tabular-nums ${changed ? "rounded bg-brand-soft px-1 font-semibold" : ""}`}
      title={changed ? `Was ${formatValue(path, before)}` : undefined}
      data-changed={changed || undefined}
    >
      {formatValue(path, value)}
      {suffix}
      {changed ? (
        <span className="ml-1 text-xs text-muted-foreground line-through">{formatValue(path, before)}</span>
      ) : null}
    </span>
  );
}

/** Row label; editing adds a remove button on rows that can be removed. */
function RowLabel({ label, custom, remove }: { label: string; custom: boolean; remove?: { inUse: number; onClick: () => void; what: string } }) {
  return (
    <span className="flex items-center gap-2">
      {label}
      {custom ? (
        <Badge variant="secondary" className="text-[10px]">
          Added
        </Badge>
      ) : null}
      {remove ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground hover:text-destructive"
          aria-label={`Remove ${label}`}
          title={remove.inUse ? `${remove.inUse} vehicle(s) use this ${remove.what}. Change them first.` : `Remove ${label}`}
          disabled={remove.inUse > 0}
          onClick={remove.onClick}
        >
          <Trash2Icon className="size-4" />
        </Button>
      ) : null}
    </span>
  );
}

/** "Add vehicle row" button under a vehicle table (editing only). */
function AddRowButton() {
  const { onAddRow } = useContext(CardContext)!;
  if (!onAddRow) return null;
  return (
    <div>
      <Button type="button" variant="outline" size="sm" onClick={() => onAddRow()}>
        <PlusIcon />
        Add vehicle row
      </Button>
    </div>
  );
}

/** Column head of an hour tier; editing adds a remove button (not on 24h). */
function TierHead({ service, hours, label }: { service: TierService; hours: number; label: string }) {
  const { onRemoveTier } = useContext(CardContext)!;
  return (
    <span className="flex items-center justify-end gap-1 whitespace-nowrap">
      {label}
      {onRemoveTier && hours !== FULL_DAY_HOURS ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6 text-muted-foreground hover:text-destructive"
          aria-label={`Remove the ${hours}h tier`}
          title={`Remove the ${hours}h tier`}
          onClick={() => {
            const more = hours < FULL_DAY_HOURS ? ` and its ${hours}h additional-hours prices` : "";
            if (confirm(`Remove the ${hours}h tier${more} from every row of this card?`)) onRemoveTier(service, hours);
          }}
        >
          <XIcon className="size-3.5" />
        </Button>
      ) : null}
    </span>
  );
}

/** Body types with their rate categories: rename, remove and add categories (editing). */
function CategoriesTable() {
  const { data, onRemoveRow, onRenameCategory, onAddRow, usage } = useContext(CardContext)!;
  const catalog = vehicleCatalog(data);
  const editing = Boolean(onRemoveRow);
  return (
    <Grid
      head={["Body type", <span key="c" className="block text-left">Rate categories</span>]}
      rowKeys={catalog.bodies.map((b) => b.key)}
      rows={catalog.bodies.map((b) => [
        b.label,
        <div key="c" className="flex w-full flex-wrap items-center gap-2">
          {b.baseRow ? (
            <Badge variant="outline" title="Cars of this body type without a category use this row">
              {b.categories.length ? "Standard (no category)" : "One rate (no categories)"}
            </Badge>
          ) : null}
          {b.categories.map((c) => {
            const inUse = usage?.rows[`${b.key}_${c.key}`] ?? 0;
            const last = !b.baseRow && b.categories.length === 1;
            return (
              <Badge key={c.key} variant="secondary" className="gap-1 py-0.5 pr-1">
                {c.label}
                {onRenameCategory ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-5"
                    aria-label={`Rename ${b.label} ${c.label}`}
                    title="Rename"
                    onClick={() => onRenameCategory(b.key, c.key)}
                  >
                    <PencilIcon className="size-3" />
                  </Button>
                ) : null}
                {onRemoveRow ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-5 hover:text-destructive"
                    aria-label={`Remove ${b.label} ${c.label}`}
                    title={
                      inUse
                        ? `${inUse} vehicle(s) use this category. Change them at Fleet first.`
                        : last
                          ? `${b.label} needs at least one category`
                          : "Remove"
                    }
                    disabled={inUse > 0 || last}
                    onClick={() => {
                      if (confirm(`Remove ${b.label} ${c.label} and its prices from this card?`)) onRemoveRow(b.key, c.key);
                    }}
                  >
                    <XIcon className="size-3" />
                  </Button>
                ) : null}
              </Badge>
            );
          })}
          {editing && onAddRow ? (
            <Button type="button" variant="ghost" size="sm" className="h-6 px-2" onClick={() => onAddRow(b.key)}>
              <PlusIcon />
              Category
            </Button>
          ) : null}
        </div>,
      ])}
    />
  );
}

/** Button under a table (editing only). */
function AddButton({ label, onClick }: { label: string; onClick?: () => void }) {
  if (!onClick) return null;
  return (
    <div>
      <Button type="button" variant="outline" size="sm" onClick={onClick}>
        <PlusIcon />
        {label}
      </Button>
    </div>
  );
}

/** Rules-table rows for a service's add-on fees: name (+ remove when editing) and amount per booking. */
function addOnRows(props: Props, service: AddOnService): { keys: string[]; rows: ReactNode[][] } {
  const list = addOnsOf(props.data, service);
  return {
    keys: list.map((a) => `fee:${a.key}`),
    rows: list.map((a, i) => [
      <RowLabel
        key="l"
        label={`${a.label} (add-on, per booking)`}
        custom
        remove={
          props.onRemoveFee
            ? {
                inUse: 0,
                what: "fee",
                onClick: () => {
                  if (confirm(`Remove the ${a.label} fee from this card?`)) props.onRemoveFee!(service, a.key);
                },
              }
            : undefined
        }
      />,
      <V key="v" path={`${service}.addOns[${i}].amount`} />,
    ]),
  };
}

export function RateCardTables(props: Props) {
  const { data, onRemoveRow, usage } = props;
  const sdFees = addOnRows(props, "selfDrive");
  const wdFees = addOnRows(props, "withDriver");
  const SD_RULES = 11;
  const WD_RULES = 8;
  const catalog = vehicleCatalog(data);
  const bodyLabel = (b: CatalogBody) => (
    <RowLabel
      label={b.label}
      custom={b.custom}
      remove={
        onRemoveRow && b.custom
          ? {
              inUse: usage?.bodies[b.key] ?? 0,
              what: "body type",
              onClick: () => {
                const rows = b.categories.length ? ` and its ${b.categories.length} category row(s)` : "";
                if (confirm(`Remove the ${b.label} body type${rows} from this card?`)) onRemoveRow(b.key, null);
              },
            }
          : undefined
      }
    />
  );
  const rowLabel = (r: CatalogRow) => (
    <RowLabel
      label={r.label}
      custom={r.custom}
      remove={
        onRemoveRow && (r.category || r.custom)
          ? {
              inUse: (r.category ? usage?.rows[r.key] : usage?.bodies[r.bodyType]) ?? 0,
              what: r.category ? "row" : "body type",
              onClick: () => {
                const what = r.category ? `the ${r.label} row` : `the ${r.label} body type and all its rows`;
                if (confirm(`Remove ${what} from this card?`)) onRemoveRow(r.bodyType, r.category);
              },
            }
          : undefined
      }
    />
  );
  const wagonCity = data.withDriver.longTerm.wagon.within_davao_city.d30;
  const mpvCity = data.withDriver.longTerm.mpv.within_davao_city.d30;

  return (
    <CardContext.Provider value={props}>
      <div className="flex flex-col gap-6">
        <Section title="Vehicle classes" description="Shared by both services. Money in pesos.">
          <Grid
            head={["Body type", "km per liter", "Carwash", "CDW per day", "Excess ₱/km"]}
            rowKeys={catalog.bodies.map((b) => b.key)}
            rows={catalog.bodies.map((b) => [
              bodyLabel(b),
              <V key="k" path={`vehicleClasses.${b.key}.kmPerLiter`} />,
              <V key="c" path={`vehicleClasses.${b.key}.carwash`} />,
              <V key="d" path={`vehicleClasses.${b.key}.cdwPerDay`} />,
              <V key="e" path={`vehicleClasses.${b.key}.excessPerKm`} />,
            ])}
          />
          <AddRowButton />
          <Grid
            head={["Setting", "Value"]}
            rows={[
              ["Mileage allowance (km per rental day)", <V key="m" path="mileageAllowanceKmPerDay" />],
            ]}
          />
        </Section>

        <Section
          title="Body types and rate categories"
          description="Each category is a price row in the daily-rate tables below: prices go by body type, category and hours. Renaming keeps the prices and the cars on it."
        >
          <CategoriesTable />
        </Section>

        <Section
          title="Self-Drive — daily rates"
          description="One price per hour tier; a rental takes the smallest tier that covers it. Tiers under 24h are also the additional-hours blocks after whole days."
        >
          <TierGrid service="selfDrive" table="daily" blockTable="additionalHours" blockSuffix="" rows={catalog.rows} rowLabel={rowLabel} />
          <div className="flex flex-wrap gap-2">
            <AddRowButton />
            <AddButton label="Add hour tier" onClick={props.onAddTier ? () => props.onAddTier!("selfDrive") : undefined} />
          </div>
        </Section>

        <Section title="Self-Drive — extras, promos and discounts">
          <Grid
            head={["Body type", "Hourly extension"]}
            rowKeys={catalog.bodies.map((b) => b.key)}
            rows={catalog.bodies.map((b) => [bodyLabel(b), <V key="h" path={`selfDrive.hourlyExtension.${b.key}`} />])}
          />
          <AddRowButton />
          <Grid
            head={["Rule", "Value"]}
            rows={[
              ["7-day discount (off the daily rate)", <V key="1" path="selfDrive.sevenDayDiscountPerDay" />],
              ["7-day discount from (days)", <V key="2" path="selfDrive.sevenDayMinDays" />],
              ["OT premium 7:01 PM – 1:00 AM", <V key="3" path="selfDrive.otPremium.evening" />],
              ["OT premium 1:01 AM – 6:00 AM", <V key="4" path="selfDrive.otPremium.overnight" />],
              ["Beyond operating hours (per day)", <V key="5" path="selfDrive.beyondOperatingHoursPerDay" />],
              ["New-client discount", <V key="6" path="selfDrive.newClientDiscountBps" />],
              ["April promo, short trips", <V key="7" path="selfDrive.promos.aprilTiered.shortBps" />],
              ["April promo, long trips", <V key="8" path="selfDrive.promos.aprilTiered.longBps" />],
              ["April promo long rate from (days)", <V key="9" path="selfDrive.promos.aprilTiered.longFromDays" />],
              ["City Saver (flat per booking)", <V key="10" path="selfDrive.promos.citySaver" />],
              ["City Saver Plus (flat per booking)", <V key="11" path="selfDrive.promos.citySaverPlus" />],
              ...sdFees.rows,
            ]}
            rowKeys={[...Array.from({ length: SD_RULES }, (_, i) => `rule:${i}`), ...sdFees.keys]}
          />
          <AddButton label="Add fee" onClick={props.onAddFee ? () => props.onAddFee!("selfDrive") : undefined} />
        </Section>

        <Section
          title="With Driver — daily rates (1–14 days)"
          description="One price per hour tier; the first day's contract hours pick the smallest tier that covers them. Each tier also has a driver-fee row below."
        >
          <TierGrid service="withDriver" table="daily" blockTable="additionalHoursCar" blockSuffix=" (car)" rows={catalog.rows} rowLabel={rowLabel} />
          <div className="flex flex-wrap gap-2">
            <AddRowButton />
            <AddButton label="Add hour tier" onClick={props.onAddTier ? () => props.onAddTier!("withDriver") : undefined} />
          </div>
        </Section>

        <Section
          title="With Driver — long-term daily rate"
          description={
            <>
              15–29 days and 30+ days, by service area. Applies from <V path="withDriver.longTermFromDays" /> and{" "}
              <V path="withDriver.longTermFullFromDays" /> days.
            </>
          }
        >
          {wagonCity > mpvCity ? (
            <p className="flex items-center gap-2 text-sm text-warning">
              <TriangleAlertIcon className="size-4" />
              Wagon “Within Davao City” is higher than MPV (as in the old sheet). Check with the owner.
            </p>
          ) : null}
          <Grid
            head={[
              "Body type",
              ...SERVICE_AREAS.flatMap((a) => [`${SERVICE_AREA_LABELS[a]} 30+`, `${SERVICE_AREA_LABELS[a]} 15–29`]),
            ]}
            rowKeys={catalog.bodies.map((b) => b.key)}
            rows={catalog.bodies.map((b) => [
              bodyLabel(b),
              ...SERVICE_AREAS.flatMap((a) => [
                <V key={`${a}30`} path={`withDriver.longTerm.${b.key}.${a}.d30`} />,
                <V key={`${a}15`} path={`withDriver.longTerm.${b.key}.${a}.d15to29`} />,
              ]),
            ])}
          />
          <AddRowButton />
        </Section>

        <Section
          title="With Driver — driver fee by one-way distance"
          description="Above the last band, the last band applies. One row per With Driver hour tier; rows under 24h also price additional driver hours."
        >
          <Grid
            head={[
              "Hours",
              ...data.withDriver.driverFee.bandMaxKm.map((_, i) => (
                <span key={i} className="flex items-center justify-end gap-1 whitespace-nowrap">
                  ≤ <V path={`withDriver.driverFee.bandMaxKm[${i}]`} /> km
                  {isAddedBand(data, i) ? (
                    props.onRemoveBand ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 text-muted-foreground hover:text-destructive"
                        aria-label={`Remove band ${i + 1}`}
                        title="Remove this band"
                        onClick={() => {
                          if (confirm(`Remove band ${i + 1} and its fees from this card?`)) props.onRemoveBand!(i);
                        }}
                      >
                        <XIcon className="size-3.5" />
                      </Button>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">
                        Added
                      </Badge>
                    )
                  ) : null}
                </span>
              )),
            ]}
            rowKeys={hourTiersOf(data, "withDriver").map(tierKey)}
            rows={hourTiersOf(data, "withDriver").map((h) => [
              <TierHead key="t" service="withDriver" hours={h} label={`${h}h`} />,
              ...data.withDriver.driverFee.bandMaxKm.map((_, i) => <V key={i} path={`withDriver.driverFee.${tierKey(h)}[${i}]`} />),
            ])}
          />
          <AddButton label="Add distance band" onClick={props.onAddBand} />
        </Section>

        <Section title="With Driver — rules and fees">
          <Grid
            head={["Rule", "Value"]}
            rows={[
              ["Working-hour driver fee", <V key="1" path="withDriver.workingHourFee" />],
              ["Working hour allowed under (km one way)", <V key="2" path="withDriver.workingHourMaxKm" />],
              ["Holiday multiplier on driver fee", <V key="3" path="withDriver.holidayMultiplier" suffix="×" />],
              ["Standby deduction (long-term parking)", <V key="4" path="withDriver.standbyDeduction" />],
              ["Service fee", <V key="5" path="withDriver.serviceFee" />],
              ["Rounding step", <V key="6" path="withDriver.roundingStep" />],
              ["Fuel km factor (round trip + 10%)", <V key="7" path="withDriver.fuelFactorTenths" />],
              ["Night differential (22:01–06:00)", <V key="8" path="withDriver.nightDiffBps" />],
              ...wdFees.rows,
            ]}
            rowKeys={[...Array.from({ length: WD_RULES }, (_, i) => `rule:${i}`), ...wdFees.keys]}
          />
          <AddButton label="Add fee" onClick={props.onAddFee ? () => props.onAddFee!("withDriver") : undefined} />
          <Grid
            head={["Body type", "Excess hour, renter's fuel", "Excess hour, ALL IN PACKAGE", "Pick-up/drop-off (unused)"]}
            rowKeys={catalog.bodies.map((b) => b.key)}
            rows={catalog.bodies.map((b) => [
              bodyLabel(b),
              <V key="r" path={`withDriver.excessHourRates.${b.key}.rentersFuel`} />,
              <V key="a" path={`withDriver.excessHourRates.${b.key}.allIn`} />,
              <V key="p" path={`withDriver.unused.pickupDropoffRate.${b.key}`} />,
            ])}
          />
          <AddRowButton />
          <Grid
            head={["Van distance rate (stored, unused)", "Value"]}
            rows={[
              ["1–150 km", <V key="1" path="withDriver.unused.vanDistanceRate.upTo150Km" />],
              ["151+ km", <V key="2" path="withDriver.unused.vanDistanceRate.above150Km" />],
            ]}
          />
        </Section>
      </div>
    </CardContext.Provider>
  );
}

/** Daily-rate table of a service: one column per hour tier (longest first), then one per additional-hours block. */
function TierGrid({
  service,
  table,
  blockTable,
  blockSuffix,
  rows,
  rowLabel,
}: {
  service: TierService;
  table: "daily";
  blockTable: "additionalHours" | "additionalHoursCar";
  blockSuffix: string;
  rows: CatalogRow[];
  rowLabel: (r: CatalogRow) => ReactNode;
}) {
  const { data } = useContext(CardContext)!;
  const tiers = hourTiersOf(data, service).reverse();
  const blocks = blockTiersOf(data, service);
  return (
    <Grid
      head={[
        "Rate",
        ...tiers.map((h) => <TierHead key={`t${h}`} service={service} hours={h} label={`${h}h`} />),
        ...blocks.map((h) => <span key={`b${h}`}>{`Add'l ${h}h${blockSuffix}`}</span>),
      ]}
      rowKeys={rows.map((r) => r.key)}
      rows={rows.map((r) => [
        rowLabel(r),
        ...tiers.map((h) => <V key={`t${h}`} path={`${service}.${table}.${r.key}.${tierKey(h)}`} />),
        ...blocks.map((h) => <V key={`b${h}`} path={`${service}.${blockTable}.${r.key}.${tierKey(h)}`} />),
      ])}
    />
  );
}

function Section({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

/** `rowKeys`: stable keys for rows that can be added or removed (vehicle rows). */
function Grid({ head, rows, rowKeys }: { head: ReactNode[]; rows: ReactNode[][]; rowKeys?: string[] }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {head.map((h, i) => (
              <TableHead key={i} className={i === 0 ? undefined : "text-right"}>
                {h}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={rowKeys?.[i] ?? i}>
              {r.map((c, j) => (
                <TableCell key={j} className={j === 0 ? "font-medium" : "text-right"}>
                  {j === 0 ? c : <div className="flex justify-end">{c}</div>}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
