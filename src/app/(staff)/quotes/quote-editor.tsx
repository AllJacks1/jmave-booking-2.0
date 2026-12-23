"use client";

import { ClipboardCopyIcon, FileDownIcon, FileTextIcon, Loader2Icon, PlusIcon, PrinterIcon, SaveIcon, SendIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Controller, useForm, useWatch, type Control, type FieldPath } from "react-hook-form";
import { toast } from "sonner";
import { NumberField, PesoField, SwitchField, TextareaField, TextField } from "@/components/form-fields";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CUSTOM_RATE_PERIOD_LABELS,
  DRIVER_RATE_MODE_LABELS,
  DRIVING_TERM_LABELS,
  OT_SLOT_LABELS,
  POINTS_PER_PESO,
  PRICING_BASIS_LABELS,
  REWARDS_MODE_LABELS,
  SD_PROMO_LABELS,
  SERVICE_AREA_LABELS,
  WD_PACKAGE_LABELS,
  findBody,
  suggestedMealPerDay,
  type AddOn,
  type BodyType,
  type VehicleCatalog,
} from "@/lib/pricing";
import { durationText, fmtDayDate, fmtPeso, fmtTime, quoteText, type QuoteDoc } from "@/lib/quotes/document";
import { MAX_TRIPS, type QuoteFormInput, type TripFormInput } from "@/lib/quotes/schema";
import { addTrip, removeTrip } from "@/lib/quotes/trips";
import type { PricePreview } from "@/lib/quotes/service";
import { cn } from "@/lib/utils";
import { TypeAvailabilityNote } from "@/components/bookings/type-availability-note";
import { Money } from "@/components/money";
import { PriceLadder, ServiceBand, SheetFacts, type SheetFact } from "@/components/quotes/price-sheet";
import { issueQuotationAction, previewPriceAction, saveDraftAction, saveQuickAction } from "./actions";
import { ClientPicker, type PickedClient } from "./client-picker";

export type VehicleOption = { id: string; displayName: string; plate: string | null; bodyType: BodyType | null };

type Props = {
  mode: "quick" | "formal";
  id: string | null;
  initial: QuoteFormInput;
  vehicles: VehicleOption[];
  initialClient: PickedClient | null;
  canOverrideBlacklist: boolean;
  businessName: string;
  /** Saved quick quotation's validity (for the copy text). */
  validUntil?: string | null;
  /** Sales+ may redeem rewards on formal quotations. */
  canRedeem?: boolean;
  revisedFromNumber?: string | null;
  /** Vehicle rows of the active rate card (body type and category choices). */
  catalog: VehicleCatalog;
  /** Add-on fees of the active rate card, per service (ticked per quotation). */
  addOns: { selfDrive: AddOn[]; withDriver: AddOn[] };
  /** Hour tiers of the active rate card, per service (manual schedule and additional-hours choices). */
  hourTiers: { selfDrive: number[]; withDriver: number[] };
};

/** Choices from the card's hour tiers, longest first; blocks are the tiers under 24h. */
function tierOptions(tiers: number[], blocks: boolean) {
  return [...tiers]
    .filter((h) => !blocks || h < 24)
    .sort((a, b) => b - a)
    .map((h) => ({ value: String(h), label: `${h} hours` }));
}

const METHODS = [
  { value: "cash", label: "Cash" },
  { value: "gcash", label: "GCash" },
  { value: "paymaya", label: "PayMaya" },
  { value: "card", label: "Card" },
  { value: "bank", label: "Bank transfer" },
];
const opts = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const NONE = "__none__";

export function QuoteEditor(props: Props) {
  const { mode, vehicles, canOverrideBlacklist, businessName } = props;
  const router = useRouter();
  const form = useForm<QuoteFormInput>({ defaultValues: props.initial });
  const { control, setValue, getValues } = form;
  const values = useWatch({ control }) as QuoteFormInput;
  const service = values.service;
  // Combined quotation: the trip cards edit one trip at a time (0 = trip 1, the form itself).
  const [trip, setTrip] = useState(0);
  /** Bumped when trips are added or removed, so the fields remount on the right trip. */
  const [tripRev, setTripRev] = useState(0);
  const tripCount = 1 + (values.extraTrips?.length ?? 0);
  const active = Math.min(trip, tripCount - 1);
  const tv: TripFormInput = active === 0 ? values : (values.extraTrips![active - 1] as TripFormInput);
  /** Field path of the trip being edited. */
  const p = (name: keyof TripFormInput) => (active === 0 ? name : `extraTrips.${active - 1}.${name}`) as FieldPath<QuoteFormInput>;
  const categoryPath = p("category");
  const [client, setClient] = useState<PickedClient | null>(props.initialClient);
  const [preview, setPreview] = useState<PricePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  /** Form state the panel currently shows; differs from `key` while pricing. */
  const [pricedKey, setPricedKey] = useState<string | null>(null);
  const [id, setId] = useState<string | null>(props.id);
  const idRef = useRef<string | null>(props.id);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [validUntil, setValidUntil] = useState<string | null>(props.validUntil ?? null);
  const key = JSON.stringify(values);
  const pricing = pricedKey !== key;

  // Live price: debounced server call (the UI never computes prices).
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const r = await previewPriceAction(getValues());
      if (n !== seq.current) return;
      setPricedKey(key);
      if (r.ok) {
        setPreview(r.data);
        setPreviewError(null);
        if (r.data.client) setClient((c) => (c && c.id === r.data.client!.id ? { ...c, ...r.data.client!, isRepeat: r.data.client!.isRepeat } : c));
      } else {
        setPreview(null);
        setPreviewError(Object.values(r.fieldErrors ?? {})[0]?.[0] ?? r.error);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [key, getValues]);

  // Formal: draft autosave.
  const first = useRef(true);
  useEffect(() => {
    if (mode !== "formal") return;
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => void saveDraftNow(), 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, mode]);

  async function saveDraftNow(): Promise<string | null> {
    setSaving(true);
    const r = await saveDraftAction({ id: idRef.current, form: getValues() });
    setSaving(false);
    if (!r.ok) {
      toast.error(r.status === 409 ? r.error : `Draft not saved: ${r.error}`);
      return null;
    }
    if (!idRef.current) {
      idRef.current = r.data.id;
      setId(r.data.id);
      window.history.replaceState(null, "", `/quotes/${r.data.id}`);
    }
    setSavedAt(new Date(r.data.savedAt).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" }));
    return r.data.id;
  }

  async function saveQuickNow(): Promise<{ id: string } | null> {
    const r = await saveQuickAction({ id: idRef.current, form: getValues() });
    if (!r.ok) {
      toast.error(r.error);
      return null;
    }
    if (!idRef.current) {
      idRef.current = r.data.id;
      setId(r.data.id);
      window.history.replaceState(null, "", `/quotes/${r.data.id}`);
    }
    setValidUntil(r.data.validUntil);
    return r.data;
  }

  async function run(label: string, f: () => Promise<void>) {
    setBusy(label);
    try {
      await f();
    } finally {
      setBusy(null);
    }
  }

  /**
   * Save first (PDFs render from the stored result), then download or open the
   * PDF. Drafts print too, marked DRAFT. `print` opens it in a new tab; the tab
   * is opened inside the click so pop-up blockers allow it.
   */
  const pdf = (opts: { print?: boolean; formal?: boolean } = {}) => {
    const tab = opts.print ? window.open("about:blank", "_blank") : null;
    return run("pdf", async () => {
      const savedId = mode === "quick" ? (await saveQuickNow())?.id : await saveDraftNow();
      if (!savedId) {
        tab?.close();
        return;
      }
      const params = new URLSearchParams();
      if (opts.formal) params.set("doc", "formal");
      if (opts.print) params.set("inline", "1");
      const url = `/api/quotations/${savedId}/pdf${params.size ? `?${params}` : ""}`;
      if (tab) {
        tab.location.href = url;
        return;
      }
      const a = document.createElement("a");
      a.href = url;
      a.download = "";
      a.click();
    });
  };
  const downloadPdf = () => pdf();

  const saveQuick = () =>
    run("save", async () => {
      if (await saveQuickNow()) toast.success("Estimate saved");
    });

  const makeFormal = () =>
    run("formal", async () => {
      const r = await saveDraftAction({ id: null, form: { ...getValues(), clientName: "", repeat: "auto", withReservationFee: true } });
      if (!r.ok) return void toast.error(r.error);
      router.push(`/quotes/${r.data.id}`);
    });

  const copyText = async () => {
    if (!preview?.result || !preview.startAt || !preview.endAt) return;
    const doc = {
      number: null,
      kind: mode,
      service: values.service,
      startAt: new Date(preview.startAt),
      endAt: new Date(preview.endAt),
      validUntil: validUntil ? new Date(validUntil) : null,
      business: { name: businessName },
      vehicleLabel: preview.vehicleLabel ?? "",
      result: preview.result,
    } as unknown as QuoteDoc;
    await navigator.clipboard.writeText(quoteText(doc));
    toast.success("Copied. Paste it into Messenger or WhatsApp.");
  };

  async function issue(overrideReason = "") {
    await run("issue", async () => {
      const draftId = idRef.current ?? (await saveDraftNow());
      if (!draftId) return;
      const r = await issueQuotationAction({ id: draftId, form: getValues(), overrideReason });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      setOverrideOpen(false);
      toast.success(`Issued ${r.data.number}`);
      router.replace(`/quotes/${draftId}`);
      router.refresh();
    });
  }

  const changeTrips = (next: QuoteFormInput, show: number) => {
    form.reset(next, { keepDefaultValues: true });
    setTripRev((n) => n + 1);
    setTrip(show);
  };
  const tp = preview?.trips[active] ?? null;
  /** Every trip prices: the quotation can be printed and issued. */
  const ready = Boolean(preview && preview.trips.length === tripCount && preview.trips.every((t) => t.result));

  const blacklisted = client?.isBlacklisted ?? false;
  const vehicle = (active === 0 && vehicles.find((v) => v.id === values.vehicleId)) || null;
  const bodyType = (vehicle?.bodyType ?? tv.bodyType) as BodyType;
  const body = findBody(props.catalog, bodyType);
  const cats = useMemo(() => body?.categories.map((c) => c.key) ?? [], [body]);
  /** The body type also has a row without a category ("Standard"). */
  const baseRow = body?.baseRow ?? false;

  // Keep the category valid for the body type.
  useEffect(() => {
    const c = getValues(categoryPath) as string | null;
    if (cats.length === 0 && c !== null) setValue(categoryPath, null);
    if (cats.length > 0 && (c ? !cats.includes(c) : !baseRow)) {
      setValue(categoryPath, baseRow ? null : cats.includes("primo") ? "primo" : cats[0]);
    }
  }, [bodyType, cats, baseRow, categoryPath, getValues, setValue]);

  const sd = service === "self_drive";
  const sharedNote =
    tripCount > 1 ? <p className="text-sm text-muted-foreground sm:col-span-2">Client type, mark-up and withholding tax apply to all trips.</p> : null;

  return (
    <div className="grid gap-5 pb-24 lg:grid-cols-[minmax(0,1fr)_420px] lg:pb-0">
      <form className="flex flex-col gap-4" onSubmit={(e) => e.preventDefault()} noValidate>
        {props.revisedFromNumber ? (
          <Alert>
            <AlertTitle>Revision of {props.revisedFromNumber}</AlertTitle>
            <AlertDescription>Issuing this gives it a new number and cancels {props.revisedFromNumber}.</AlertDescription>
          </Alert>
        ) : null}

        {mode === "formal" ? (
          <TripTabs
            count={tripCount}
            active={active}
            problems={preview?.trips.map((t) => Boolean(t.error)) ?? []}
            onSelect={setTrip}
            onAdd={() => changeTrips(addTrip(getValues(), active), tripCount)}
            onRemove={() => changeTrips(removeTrip(getValues(), active), Math.max(0, active - 1))}
          />
        ) : null}

        <Card key={`vehicle-${active}-${tripRev}`}>
          <CardHeader>
            <CardTitle>Service and vehicle{tripCount > 1 ? ` · trip ${active + 1}` : ""}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label>Service</Label>
              <div className="grid grid-cols-2 sm:max-w-md" role="radiogroup" aria-label="Service">
                {(["self_drive", "with_driver"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={service === s}
                    onClick={() => setValue("service", s)}
                    className={cn(
                      "relative h-11 border-2 px-3 font-display text-lg tracking-wide uppercase outline-none first:rounded-l-md last:rounded-r-md focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                      service === s
                        ? s === "self_drive"
                          ? "z-[1] border-rule bg-brand text-brand-foreground"
                          : "z-[1] border-rule bg-ink text-ink-foreground"
                        : "border-input bg-card text-muted-foreground hover:text-foreground",
                      s === "with_driver" && "-ml-0.5",
                    )}
                  >
                    {s === "self_drive" ? "Self-Drive" : "With Driver"}
                  </button>
                ))}
              </div>
            </div>
            {active === 0 && values.vehicleId ? (
              // Quotations made before cars were assigned at confirm may still name one.
              <div className="flex flex-col gap-1 sm:col-span-2" data-testid="legacy-vehicle">
                <Label>Car (from an earlier version)</Label>
                <p className="flex items-center gap-3 text-sm">
                  <span>{vehicle ? `${vehicle.displayName}${vehicle.plate ? ` · ${vehicle.plate}` : ""}` : "Car no longer active"}</span>
                  <Button type="button" variant="outline" size="sm" onClick={() => setValue("vehicleId", null)}>
                    Remove car
                  </Button>
                </p>
                <p className="text-xs text-muted-foreground">New quotations carry only the type and category. The car is assigned when the booking is confirmed.</p>
              </div>
            ) : null}
            <Choice
              control={control}
              name={p("bodyType")}
              label="Body type"
              disabled={!!vehicle?.bodyType}
              options={props.catalog.bodies.map((b) => ({ value: b.key, label: b.label }))}
              display={vehicle?.bodyType ?? undefined}
            />
            <Choice
              control={control}
              name={p("category")}
              label="Category"
              disabled={cats.length === 0}
              options={(body?.categories ?? []).map((c) => ({ value: c.key, label: !sd && c.key === "budgetmile" ? "Regular (Budgetmile)" : c.label }))}
              noneLabel={cats.length === 0 || baseRow ? "Standard" : undefined}
            />
            {mode === "formal" ? <TypeAvailabilityNote availability={tp?.availability ?? null} className="sm:col-span-2" /> : null}
            {mode === "quick" ? (
              <TextField control={control} name="clientName" label="Client name (optional)" autoComplete="off" />
            ) : null}
          </CardContent>
        </Card>

        {mode === "formal" ? (
          <Card>
            <CardHeader>
              <CardTitle>Client</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <ClientPicker
                  value={client}
                  onChange={(c) => {
                    setClient(c);
                    setValue("clientId", c?.id ?? null);
                  }}
                />
              </div>
              {blacklisted ? (
                <Alert variant="destructive" className="sm:col-span-2" data-testid="blacklist-warning">
                  <TriangleAlertIcon />
                  <AlertTitle>This client is blacklisted</AlertTitle>
                  <AlertDescription>
                    {client?.blacklistReason ? `Reason: ${client.blacklistReason}. ` : ""}
                    {canOverrideBlacklist
                      ? "You can issue only with a reason, which is recorded."
                      : "Issuing is blocked. Ask an Admin to review."}
                  </AlertDescription>
                </Alert>
              ) : null}
              <Choice
                control={control}
                name="repeat"
                label="Repeat / new client"
                options={[
                  { value: "auto", label: client ? `From history (${client.isRepeat ? "repeat" : "new"})` : "From history" },
                  { value: "repeat", label: "Repeat client" },
                  { value: "new", label: "New client (5% discount)" },
                ]}
                description={sd ? "New clients get the 5% new-client discount." : undefined}
              />
              <TextField
                control={control}
                name="contactDesignation"
                label="Contact's designation (optional)"
                description="Printed on the formal quotation letter, e.g. “HR Manager”."
                autoComplete="off"
              />
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="pt-0">
              <Controller
                control={control}
                name="repeat"
                render={({ field }) => (
                  <Field orientation="horizontal">
                    <input
                      id="repeat-client"
                      type="checkbox"
                      className="size-4"
                      checked={field.value === "repeat"}
                      onChange={(e) => field.onChange(e.target.checked ? "repeat" : "new")}
                    />
                    <FieldLabel htmlFor="repeat-client" className="font-normal">
                      Repeat client (no 5% new-client discount)
                    </FieldLabel>
                  </Field>
                )}
              />
            </CardContent>
          </Card>
        )}

        <Card key={`schedule-${active}-${tripRev}`}>
          <CardHeader>
            <CardTitle>
              {sd ? "Schedule and area" : "Trip"}
              {tripCount > 1 ? ` · trip ${active + 1}` : ""}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <TextField control={control} name={p("startDate")} label={sd ? "Release date" : "Pick-up date"} type="date" />
            <TextField control={control} name={p("startTime")} label={sd ? "Release time" : "Pick-up time"} type="time" />
            {sd ? (
              <>
                <TextField control={control} name={p("endDate")} label="Return date" type="date" />
                <TextField control={control} name={p("endTime")} label="Return time" type="time" />
              </>
            ) : (
              <>
                <TextField control={control} name={p("endTime")} label="End time (each day)" type="time" />
                <NumberField control={control} name={p("wdDays")} label="Days" />
              </>
            )}
            {sd && mode === "formal" ? <TextField control={control} name={p("areaFrom")} label="Area of use: from" /> : null}
            <TextField control={control} name={p("destination")} label={sd ? (mode === "formal" ? "Area of use: to (destination)" : "Destination") : "Destination / service area"} />
            {!sd && mode === "formal" ? (
              <>
                <TextField control={control} name={p("pickupPlace")} label="Pick-up place" />
                <TextField control={control} name={p("dropoffPlace")} label="Drop-off place" />
                <div className="sm:col-span-2">
                  <TextareaField control={control} name={p("itinerary")} label="Itinerary" rows={2} />
                </div>
              </>
            ) : null}
            {sd && mode === "formal" ? (
              <>
                <Choice
                  control={control}
                  name={p("scheduleMode")}
                  label="Days and hours"
                  options={[
                    { value: "auto", label: "From dates" },
                    { value: "manual", label: "Set by hand" },
                  ]}
                  description={
                    tp?.schedule && tv.scheduleMode === "auto"
                      ? `${tp.schedule.days} day(s), ${tp.schedule.hoursTier}h${tp.schedule.additionalHoursBlock ? ` + ${tp.schedule.additionalHoursBlock}h block` : ""}`
                      : undefined
                  }
                />
                {tv.scheduleMode === "manual" ? (
                  <>
                    <NumberField control={control} name={p("days")} label="Days" />
                    <Choice control={control} name={p("hoursTier")} label="Hours" parse={Number} options={tierOptions(props.hourTiers.selfDrive, false)} />
                    <Choice control={control} name={p("additionalHoursBlock")} label="Additional hours block" parse={Number} noneLabel="None" options={tierOptions(props.hourTiers.selfDrive, true)} />
                  </>
                ) : null}
                <NumberField control={control} name={p("extensionHours")} label="Hourly extension (hours)" />
                <Choice
                  control={control}
                  name={p("otPremiumSlot")}
                  label="OT premium"
                  options={[{ value: "auto", label: `From times${tp?.schedule ? ` (${OT_SLOT_LABELS[tp.schedule.otSlot]})` : ""}` }, ...opts(OT_SLOT_LABELS)]}
                />
              </>
            ) : null}
          </CardContent>
        </Card>

        <Card key={`charges-${active}-${tripRev}`}>
          <CardHeader>
            <CardTitle>
              {mode === "quick" ? "Key extras" : "Charges"}
              {tripCount > 1 ? ` · trip ${active + 1}` : ""}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <NumberField control={control} name={p("oneWayDistanceKm")} label="One-way distance (km)" step="0.1" />
            {sd ? (
              <>
                <PesoField control={control} name={p("deliveryFee")} label="Delivery fee (₱)" emptyAs={0} />
                {mode === "formal" ? <PesoField control={control} name={p("pickupFee")} label="Pick-up fee (₱)" emptyAs={0} /> : null}
                <div className="flex flex-col gap-3 sm:col-span-2">
                  <SwitchField control={control} name={p("withCdw")} label="With CDW" />
                  {mode === "quick" ? <SwitchField control={control} name="withReservationFee" label={`Reservation fee (${fmtPeso(values.reservationFee ?? 0)})`} /> : null}
                  {mode === "formal" ? (
                    <>
                      <SwitchField control={control} name={p("includeFuel")} label="Include estimated fuel" />
                      <SwitchField control={control} name={p("beyondOperatingHours")} label="Beyond operating hours (10:01 PM – 5:29 AM)" />
                      <SwitchField control={control} name={p("sevenDayDiscount")} label="7-day discount" />
                    </>
                  ) : null}
                </div>
                {mode === "formal" ? (
                  <>
                    <Choice control={control} name={p("promo")} label="Promo" options={opts(SD_PROMO_LABELS)} />
                    <SwitchField control={control} name={p("customRateOn")} label="Custom rental rate" description="Replaces the rate card's daily rate." />
                    {tv.customRateOn ? (
                      <>
                        <PesoField control={control} name={p("customRate")} label="Custom rate (₱)" emptyAs={0} />
                        <Choice
                          control={control}
                          name={p("customRatePer")}
                          label="Rate is"
                          options={opts(CUSTOM_RATE_PERIOD_LABELS)}
                          description="A monthly rate is pro-rated by day."
                        />
                        <div className="sm:col-span-2">
                          <TextareaField control={control} name={p("customRateReason")} label="Reason for the custom rate (staff only)" description="Required to issue. Kept in the audit log." rows={2} />
                        </div>
                      </>
                    ) : null}
                    <PesoField control={control} name={p("sdDiscount")} label="Less discount (₱)" emptyAs={0} />
                    {sharedNote}
                    <SwitchField control={control} name="sdMarkupOn" label="Add mark-up" description="Hidden from the client: folded into the price." />
                    {/* Stays visible while out of range, so a hidden value cannot block pricing and saves. */}
                    {values.sdMarkupOn || !((values.sdMarkupPct ?? 0) >= 0 && (values.sdMarkupPct ?? 0) <= 100) ? <NumberField control={control} name="sdMarkupPct" label="Mark-up (% of rental total)" step="0.5" /> : null}
                    <SwitchField control={control} name="sdWithholdingTax" label="Less 5% withholding tax" description="Client withholds 5% of the rental total, not of the deposit." />
                  </>
                ) : null}
              </>
            ) : (
              <>
                <Choice control={control} name={p("pricingBasis")} label="Pricing basis" options={opts(PRICING_BASIS_LABELS)} />
                <Choice
                  control={control}
                  name={p("mealMode")}
                  label="Driver's meal"
                  options={[
                    {
                      value: "auto",
                      label: tp?.result?.service === "with_driver" ? `From hours (${fmtPeso(suggestedMealPerDay(tp.result.hoursTier))} per day)` : "From hours",
                    },
                    { value: "manual", label: "Set by hand" },
                  ]}
                />
                {tv.mealMode === "auto" ? null : (
                  <PesoField control={control} name={p("mealPerDay")} label="Meal per day (₱)" emptyAs={0} description="Suggested: 8h ₱100, 10–12h ₱200, 24h ₱300. ₱0 = no meal." />
                )}
                {mode === "formal" ? (
                  <>
                    <Choice control={control} name={p("package")} label="Trip type" options={opts(WD_PACKAGE_LABELS)} />
                    <Choice control={control} name={p("drivingTerm")} label="Driving term" options={opts(DRIVING_TERM_LABELS)} />
                    <Choice control={control} name={p("driverRateMode")} label="Driver rate" options={opts(DRIVER_RATE_MODE_LABELS)} />
                    <Choice control={control} name={p("wdAdditionalHoursBlock")} label="Additional hours block" parse={Number} noneLabel="None" options={tierOptions(props.hourTiers.withDriver, true)} />
                    <Choice control={control} name={p("serviceArea")} label="Service area (15+ days)" options={opts(SERVICE_AREA_LABELS)} />
                    <Choice
                      control={control}
                      name={p("event")}
                      label="Event"
                      options={[
                        { value: "auto", label: "From holiday list" },
                        { value: "regular", label: "Regular day" },
                        { value: "holiday", label: "Holiday" },
                      ]}
                    />
                    <Choice
                      control={control}
                      name="clientType"
                      label="Client type"
                      options={[
                        { value: "auto", label: "From client" },
                        { value: "individual", label: "Individual" },
                        { value: "corporate", label: "Corporate" },
                      ]}
                    />
                    {sharedNote}
                    <SwitchField control={control} name="markupOn" label="Add mark-up" description="Hidden from the client: folded into the price." />
                    {/* Stays visible while out of range, so a hidden value cannot block pricing and saves. */}
                    {values.markupOn || !((values.markupPct ?? 0) >= 0 && (values.markupPct ?? 0) <= 100) ? <NumberField control={control} name="markupPct" label="Mark-up (% of grand total)" step="0.5" /> : null}
                    <SwitchField control={control} name="withholdingTax" label="Less 2% withholding tax" description="Client withholds 2% of the grand total." />
                    <PesoField control={control} name={p("accommodationPerDay")} label="Accommodation per day (₱)" emptyAs={0} />
                    <PesoField control={control} name={p("discount")} label="Less discount (₱)" emptyAs={0} />
                  </>
                ) : null}
              </>
            )}
            <AddOnChecks
              key={sd ? "sd" : "wd"}
              control={control}
              name={p(sd ? "sdAddOns" : "wdAddOns")}
              list={sd ? props.addOns.selfDrive : props.addOns.withDriver}
            />
          </CardContent>
        </Card>

        {mode === "formal" ? (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Payment{tripCount > 1 ? " · all trips" : ""}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <SwitchField control={control} name="withReservationFee" label="Ask for a reservation fee" description={tripCount > 1 ? "One fee for the whole quotation, recorded on trip 1." : undefined} />
                </div>
                {values.withReservationFee !== false ? (
                  <>
                    <PesoField control={control} name="reservationFee" label="Reservation fee (₱)" emptyAs={0} />
                    <Choice control={control} name="reservationMethod" label="Reservation paid by" options={METHODS} />
                  </>
                ) : null}
                <Choice control={control} name="rentalMethod" label="Rental paid by" options={METHODS} />
                {sd ? (
                  <>
                    <PesoField key={`deposit-${active}-${tripRev}`} control={control} name={p("deposit")} label={tripCount > 1 ? `Security deposit, trip ${active + 1} (₱)` : "Security deposit (₱)"} emptyAs={0} />
                    <Choice control={control} name="depositMethod" label="Deposit paid by" options={METHODS} />
                  </>
                ) : null}
                <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                  <PesoField control={control} name="fuelPrices.gasoline" label="Gasoline /L" />
                  <PesoField control={control} name="fuelPrices.premium" label="Premium /L" />
                  <PesoField control={control} name="fuelPrices.diesel" label="Diesel /L" />
                </div>
              </CardContent>
            </Card>
            {props.canRedeem ? (
              <RewardsCard control={control} preview={preview} rewardsMode={values.rewardsMode ?? "none"} hasClient={Boolean(values.clientId)} />
            ) : null}
            {!sd ? (
              <Card key={`driver-${active}-${tripRev}`}>
                <CardHeader>
                  <CardTitle>Driver{tripCount > 1 ? ` · trip ${active + 1}` : ""}</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2">
                  <TextField control={control} name={p("driverName")} label="Driver name" description="Blank = “To be assigned upon confirmation”." />
                  <TextField control={control} name={p("driverContact")} label="Driver contact" />
                </CardContent>
              </Card>
            ) : null}
            <Card>
              <CardHeader>
                <CardTitle>Internal notes</CardTitle>
              </CardHeader>
              <CardContent>
                <TextareaField control={control} name="notes" label="Notes (staff only, never on the client copy)" rows={3} />
              </CardContent>
            </Card>
          </>
        ) : null}
      </form>

      <div className="flex flex-col gap-4 lg:sticky lg:top-18 lg:h-fit">
        <PricePanel
          preview={preview && tp ? { ...preview, ...tp } : null}
          error={previewError ?? tp?.error ?? null}
          pricing={pricing}
          sd={sd}
          estimate={mode === "quick"}
          title={tripCount > 1 ? `Trip ${active + 1} of ${tripCount}` : undefined}
        />
        {tripCount > 1 ? <CombinedPanel preview={preview} active={active} pricing={pricing} onSelect={setTrip} /> : null}
        <Card>
          <CardContent className="flex flex-col gap-2">
            {mode === "quick" ? (
              <>
                <Button type="button" size="lg" onClick={downloadPdf} disabled={!preview?.result || !!busy}>
                  {busy === "pdf" ? <Loader2Icon className="animate-spin" /> : <FileDownIcon />}
                  Download PDF
                </Button>
                <Button type="button" variant="secondary" onClick={() => pdf({ print: true })} disabled={!preview?.result || !!busy}>
                  <PrinterIcon />
                  View / print
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="secondary" onClick={copyText} disabled={!preview?.result}>
                    <ClipboardCopyIcon />
                    Copy text
                  </Button>
                  <Button type="button" variant="secondary" onClick={saveQuick} disabled={!preview?.result || !!busy}>
                    <SaveIcon />
                    Save
                  </Button>
                </div>
                <Button type="button" variant="outline" onClick={makeFormal} disabled={!!busy}>
                  <FileTextIcon />
                  Make formal
                </Button>
                {id ? <p className="text-xs text-muted-foreground">Saved as an estimate. It has no number.</p> : null}
              </>
            ) : (
              <>
                <Button
                  type="button"
                  size="lg"
                  onClick={() => (blacklisted ? setOverrideOpen(true) : issue())}
                  disabled={!ready || !client || !!busy || (blacklisted && !canOverrideBlacklist)}
                >
                  {busy === "issue" ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
                  Issue quotation
                </Button>
                {!client ? <p className="text-xs text-muted-foreground">Choose or add a client to issue.</p> : null}
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Draft PDFs">
                  <Button type="button" variant="secondary" onClick={() => pdf({ print: true })} disabled={!ready || !!busy} title="Client copy, marked DRAFT">
                    {busy === "pdf" ? <Loader2Icon className="animate-spin" /> : <PrinterIcon />}
                    Print draft
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => pdf()} disabled={!ready || !!busy} title="Download the client copy, marked DRAFT">
                    <FileDownIcon />
                    Draft PDF
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="col-span-2"
                    onClick={() => pdf({ formal: true, print: true })}
                    disabled={!ready || !!busy}
                    title="Formal quotation letter with Annex A, marked DRAFT"
                  >
                    <FileTextIcon />
                    Formal quotation (draft)
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {saving ? "Saving draft…" : savedAt ? `Draft saved ${savedAt}` : id ? "Draft" : "Not saved yet"}
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {preview?.combined ? <MobileTotal result={preview.combined} trips={tripCount} /> : preview?.result && tripCount === 1 ? <MobileTotal result={preview.result} /> : null}

      <OverrideDialog open={overrideOpen} onOpenChange={setOverrideOpen} busy={busy === "issue"} onConfirm={(reason) => issue(reason)} />
    </div>
  );
}

/** Trips of the quotation. One trip is an ordinary quotation; adding one makes it a combined quotation. */
function TripTabs({
  count,
  active,
  problems,
  onSelect,
  onAdd,
  onRemove,
}: {
  count: number;
  active: number;
  problems: boolean[];
  onSelect: (i: number) => void;
  onAdd: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-card p-2 ring-1 ring-border" role="group" aria-label="Trips" data-testid="trip-tabs">
      {count > 1
        ? Array.from({ length: count }, (_, i) => (
            <Button key={i} type="button" size="sm" variant={i === active ? "default" : "outline"} aria-pressed={i === active} onClick={() => onSelect(i)}>
              {problems[i] ? <TriangleAlertIcon aria-label="Needs attention" /> : null}
              Trip {i + 1}
            </Button>
          ))
        : null}
      <Button type="button" size="sm" variant="outline" onClick={onAdd} disabled={count >= MAX_TRIPS}>
        <PlusIcon />
        Add trip
      </Button>
      {count > 1 ? (
        <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={onRemove}>
          <Trash2Icon />
          Remove trip {active + 1}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">Several trips on one quotation: one number, one total.</p>
      )}
    </div>
  );
}

/** Price of every trip and the total of a combined quotation. */
function CombinedPanel({ preview, active, pricing, onSelect }: { preview: PricePreview | null; active: number; pricing: boolean; onSelect: (i: number) => void }) {
  const c = preview?.combined ?? null;
  const total = (r: NonNullable<PricePreview["result"]>) => (r.service === "self_drive" ? r.total : r.grandTotal);
  return (
    <section aria-label="All trips" aria-busy={pricing} className="overflow-hidden rounded-md bg-card ring-1 ring-border" data-testid="combined-panel">
      <h2 className="label-caps border-b border-border px-5 py-3">All trips</h2>
      <ul>
        {(preview?.trips ?? []).map((t, i) => (
          <li key={i} className="border-b border-border">
            <button type="button" onClick={() => onSelect(i)} aria-current={i === active} className={cn("flex w-full items-baseline justify-between gap-3 px-5 py-2.5 text-left text-sm hover:bg-muted", i === active && "font-semibold")}>
              <span>
                Trip {i + 1}
                <span className="block text-xs font-normal text-muted-foreground">
                  {t.vehicleLabel}
                  {t.startAt ? ` · ${fmtDayDate(new Date(t.startAt))}` : ""}
                </span>
              </span>
              {t.result ? <Money centavos={total(t.result)} /> : <span className="text-negative">{t.error ?? "No price"}</span>}
            </button>
          </li>
        ))}
      </ul>
      {c ? (
        <dl className="flex flex-col gap-1 bg-brand px-5 py-3 text-brand-foreground">
          <div className="flex items-baseline justify-between gap-3 text-sm font-semibold">
            <dt>{c.service === "self_drive" ? "Rental total" : "Grand total"}</dt>
            <dd>
              <Money centavos={total(c)} />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 text-sm font-semibold">
            <dt>Due today</dt>
            <dd>
              <Money centavos={c.payable.dueToday} />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 font-bold" data-testid="combined-total">
            <dt>{c.service === "self_drive" ? "Total contract value" : c.withholdingTax ? "Amount payable" : "To pay"}</dt>
            <dd>
              <Money centavos={c.service === "self_drive" ? c.payable.totalContractValue : c.amountPayable} className="font-display text-3xl leading-none" />
            </dd>
          </div>
        </dl>
      ) : (
        <p className="px-5 py-3 text-sm text-muted-foreground">The total shows when every trip has a price.</p>
      )}
    </section>
  );
}

function OverrideDialog({
  open,
  onOpenChange,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  busy: boolean;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Issue for a blacklisted client</DialogTitle>
          <DialogDescription>The reason is stored with the quotation and in the audit log.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="override-reason">Reason</Label>
          <Textarea id="override-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
        </div>
        <DialogFooter>
          <Button type="button" variant="destructive" disabled={!reason.trim() || busy} onClick={() => onConfirm(reason.trim())}>
            Issue anyway
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Select bound to any scalar value; `parse` turns the option string back. */
function RewardsCard({
  control,
  preview,
  rewardsMode,
  hasClient,
}: {
  control: Control<QuoteFormInput>;
  preview: PricePreview | null;
  rewardsMode: string;
  hasClient: boolean;
}) {
  const loyalty = preview?.loyalty ?? null;
  const redemption = preview?.result?.rewards ?? null;
  return (
    <Card data-testid="rewards-card">
      <CardHeader>
        <CardTitle>Rewards</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="text-sm sm:col-span-2">
          {!hasClient ? (
            <span className="text-muted-foreground">Choose a client to see their loyalty card.</span>
          ) : loyalty ? (
            <span>
              Card <strong>{loyalty.cardNo}</strong> · <strong data-testid="rewards-balance">{loyalty.balance.toLocaleString("en-PH")}</strong> points (
              {fmtPeso(Math.max(0, Math.floor(loyalty.balance / POINTS_PER_PESO)) * 100)}) ·{" "}
              {loyalty.expired ? <Badge variant="destructive">Expired {loyalty.expiresAt}</Badge> : <>valid until {loyalty.expiresAt}</>}
            </span>
          ) : (
            <span className="text-muted-foreground">This client has no loyalty card yet (it is created on their first returned booking).</span>
          )}
        </div>
        <Choice control={control} name="rewardsMode" label="Redeem" options={opts(REWARDS_MODE_LABELS)} disabled={!loyalty} />
        {rewardsMode === "discount" ? (
          <NumberField control={control} name="rewardsPoints" label="Points to redeem" description={`${POINTS_PER_PESO} points = ₱1`} />
        ) : rewardsMode === "free_hours" ? (
          <NumberField control={control} name="rewardsHours" label="Free hours" description="Priced at the car's hourly extension rate" />
        ) : null}
        {redemption ? (
          <p className="text-muted-foreground text-sm sm:col-span-2">
            Uses {redemption.points.toLocaleString("en-PH")} points, deducted when the booking is confirmed and refunded if it is cancelled.
          </p>
        ) : null}
        {preview?.rewardsProblem ? (
          <Alert variant="destructive" className="sm:col-span-2">
            <TriangleAlertIcon />
            <AlertTitle>Cannot issue with this redemption</AlertTitle>
            <AlertDescription>{preview.rewardsProblem}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** Add-on fees of the rate card as checkboxes (one line each, per booking). Ticked keys the card no longer has stay listed so they can be unticked. */
function AddOnChecks({ control, name, list }: { control: Control<QuoteFormInput>; name: FieldPath<QuoteFormInput>; list: AddOn[] }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => {
        const ticked: string[] = (field.value as string[] | undefined) ?? [];
        const gone = ticked.filter((k) => !list.some((a) => a.key === k));
        if (!list.length && !gone.length) return <></>;
        const toggle = (key: string, on: boolean) => field.onChange(on ? [...ticked, key] : ticked.filter((k) => k !== key));
        return (
          <fieldset className="flex flex-col gap-2 sm:col-span-2" data-testid="add-ons">
            <legend className="mb-1 text-sm font-medium">Add-on fees</legend>
            {list.map((a) => (
              <Label key={a.key} className="flex items-center gap-2 font-normal">
                <Checkbox checked={ticked.includes(a.key)} onCheckedChange={(v) => toggle(a.key, v === true)} />
                <span>{a.label}</span>
                <span className="text-muted-foreground tabular-nums">{fmtPeso(a.amount)} per booking</span>
              </Label>
            ))}
            {gone.map((k) => (
              <Label key={k} className="flex items-center gap-2 font-normal text-muted-foreground">
                <Checkbox checked onCheckedChange={() => toggle(k, false)} />
                <span>{k} (no longer on the rate card)</span>
              </Label>
            ))}
          </fieldset>
        );
      }}
    />
  );
}

function Choice({
  control,
  name,
  label,
  options,
  noneLabel,
  disabled,
  description,
  parse,
  display,
}: {
  control: Control<QuoteFormInput>;
  name: FieldPath<QuoteFormInput>;
  label: string;
  options: { value: string; label: string }[];
  noneLabel?: string;
  disabled?: boolean;
  description?: ReactNode;
  parse?: (v: string) => unknown;
  /** Show this value instead of the field's (e.g. the chosen vehicle's body type). */
  display?: string;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => {
        const raw = display ?? field.value;
        const v = raw === null || raw === undefined || raw === "" ? (noneLabel ? NONE : "") : String(raw);
        return (
          <Field>
            <FieldLabel htmlFor={name}>{label}</FieldLabel>
            <Select disabled={disabled} value={v} onValueChange={(s) => field.onChange(s === NONE ? null : parse ? parse(s) : s)}>
              <SelectTrigger id={name} className="w-full">
                <SelectValue placeholder="Choose…" />
              </SelectTrigger>
              <SelectContent>
                {noneLabel ? <SelectItem value={NONE}>{noneLabel}</SelectItem> : null}
                {options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {description ? <FieldDescription>{description}</FieldDescription> : null}
          </Field>
        );
      }}
    />
  );
}

/** Phone: the amount that matters stays on screen while the form scrolls. */
function MobileTotal({ result: r, trips }: { result: NonNullable<PricePreview["result"]>; trips?: number }) {
  const sd = r.service === "self_drive";
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-3 border-t-2 border-rule bg-brand px-4 py-3 text-brand-foreground lg:hidden"
      data-testid="mobile-total"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-bold">
          {sd ? "Self-Drive" : "With Driver"} · {trips ? `${trips} trips` : durationText({ result: r } as Pick<QuoteDoc, "result">)}
        </p>
        <p className="text-xs font-medium">{sd ? "Total contract value" : r.withholdingTax ? "Amount payable" : "Grand total"}</p>
        <Money centavos={sd ? r.payable.totalContractValue : r.amountPayable} className="font-display text-2xl leading-none" />
      </div>
      <a href="#price-panel" className="rounded-md border-2 border-rule px-3 py-2 text-sm font-bold">
        Breakdown
      </a>
    </div>
  );
}

function factsFor(preview: PricePreview, r: NonNullable<PricePreview["result"]>): SheetFact[] {
  const sd = r.service === "self_drive";
  const when = (iso: string | null) => {
    if (!iso) return "—";
    const d = new Date(iso);
    return `${fmtDayDate(d)}, ${fmtTime(d)}`;
  };
  const facts: SheetFact[] = [{ label: "Car", value: preview.vehicleLabel ?? "—", emphasis: true }];
  facts.push({ label: sd ? "Release" : "Pick-up", value: when(preview.startAt) });
  facts.push({ label: sd ? "Return" : "End", value: when(preview.endAt) });
  facts.push({ label: "Duration", value: durationText({ result: r } as Pick<QuoteDoc, "result">) });
  if (sd) {
    facts.push({
      label: "Client",
      value: r.standardRental !== null ? "Custom rental rate" : preview.clientIsRepeat === false ? "New client · 5% discount" : preview.clientIsRepeat ? "Repeat client · no discount" : "—",
    });
  } else {
    facts.push({ label: "Package", value: `${r.hoursTier}h${r.isHoliday ? " · Holiday rate" : ""}` });
  }
  return facts;
}

export function PricePanel({
  preview,
  error,
  pricing,
  sd,
  estimate,
  title,
}: {
  preview: PricePreview | null;
  error: string | null;
  pricing: boolean;
  sd: boolean;
  estimate?: boolean;
  /** Which trip of a combined quotation this is. */
  title?: string;
}) {
  const r = preview?.result ?? null;
  return (
    <section
      id="price-panel"
      aria-label="Price"
      aria-busy={pricing}
      className="scroll-mt-20 overflow-hidden rounded-md bg-card ring-1 ring-border"
      data-testid="price-panel"
    >
      <ServiceBand service={r?.service ?? (sd ? "self_drive" : "with_driver")}>
        {pricing ? <Loader2Icon className="size-4 animate-spin" aria-label="Pricing" /> : null}
        <span>{title ?? (estimate ? "Estimate" : "Quotation")}</span>
      </ServiceBand>
      {r && preview ? <SheetFacts facts={factsFor(preview, r)} /> : null}
      {error || r?.warnings.length ? (
        <div className="flex flex-col gap-2 border-b border-border px-5 py-3">
          {error ? (
            <p className="flex items-start gap-2 text-sm font-medium text-negative" role="alert">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          ) : null}
          {r?.warnings.map((w) => (
            <p key={w} className="flex items-start gap-2 text-sm font-medium text-warning">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      ) : null}
      {r ? (
        <div className={cn("transition-opacity", pricing && "opacity-60")}>
          <PriceLadder result={r} />
        </div>
      ) : !error ? (
        <p className="px-5 py-6 text-sm text-muted-foreground">Fill in the car and dates to see the price.</p>
      ) : null}
    </section>
  );
}
