"use client";

import { SaveIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { RateCardTables } from "@/components/rates/rate-card-tables";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { describePath, setPath } from "@/lib/pricing/paths";
import { diffRateCards, rateCardDataSchema, type RateCardData } from "@/lib/pricing/rate-card";
import { removeVehicleRow } from "@/lib/pricing/vehicle-rows";
import { removeHourTier, type TierService } from "@/lib/pricing/hour-tiers";
import { removeAddOn, removeDriverBand, type AddOnService } from "@/lib/pricing/add-ons";
import { reviseActiveRateCardAction, updateDraftAction } from "../../actions";
import { AddBandDialog, AddFeeDialog, AddHourTierDialog, RenameCategoryDialog } from "./add-rule-dialogs";
import { AddVehicleRowDialog } from "./add-vehicle-row-dialog";

/** Zod issue path (`withDriver.driverFee.h8.0`) → table path (`withDriver.driverFee.h8[0]`). */
function tablePath(path: (string | number | symbol)[]): string {
  return path.map((p, i) => (typeof p === "number" ? `[${p}]` : `${i ? "." : ""}${String(p)}`)).join("");
}

export function RateCardEditor({
  id,
  version,
  mode,
  name: initialName,
  notes: initialNotes,
  data: initialData,
  compareTo,
  usage,
}: {
  id: string;
  version: number;
  /** `active`: saving makes a new active version instead of changing this card. */
  mode: "draft" | "active";
  name: string;
  notes: string;
  data: RateCardData;
  compareTo: RateCardData;
  /** Vehicles per body type / rate row: rows in use cannot be removed. */
  usage: { bodies: Record<string, number>; rows: Record<string, number> };
}) {
  const router = useRouter();
  const [data, setData] = useState<RateCardData>(initialData);
  const [name, setName] = useState(initialName);
  const [notes, setNotes] = useState(initialNotes);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  /** Add-row dialog: open with an optional preselected body type. */
  const [adding, setAdding] = useState<{ body?: string } | null>(null);
  const [addingTier, setAddingTier] = useState<TierService | null>(null);
  const [renaming, setRenaming] = useState<{ bodyType: string; category: string } | null>(null);
  const [addingFee, setAddingFee] = useState<AddOnService | null>(null);
  const [addingBand, setAddingBand] = useState(false);

  const unsaved = diffRateCards(initialData, data).length;

  function onChange(path: string, value: number | null) {
    setData((d) => setPath(d, path, value));
  }

  function removeRow(bodyType: string, category: string | null) {
    const r = removeVehicleRow(data, bodyType, category);
    if ("error" in r) return void toast.error(r.error);
    setData(r.data);
    setErrors({});
  }

  function removeTier(service: TierService, hours: number) {
    const r = removeHourTier(data, service, hours);
    if ("error" in r) return void toast.error(r.error);
    setData(r.data);
    setErrors({});
  }

  function removeBand(index: number) {
    const r = removeDriverBand(data, index);
    if ("error" in r) return void toast.error(r.error);
    setData(r.data);
    setErrors({});
  }

  function save() {
    setFormError(null);
    const parsed = rateCardDataSchema.safeParse(data);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) errs[tablePath(issue.path)] ??= issue.message;
      setErrors(errs);
      const first = Object.keys(errs)[0];
      setFormError(`${Object.keys(errs).length} value(s) need fixing, e.g. ${describePath(first)}: ${errs[first]}.`);
      return;
    }
    setErrors({});
    if (mode === "active") {
      if (!unsaved && name === initialName && notes === initialNotes) return void toast.info("No changes to save.");
      const msg = `Save as a new version and make it active? v${version} is archived; new quotations use the new rates from now on.`;
      if (!confirm(msg)) return;
    }
    start(async () => {
      const input = { id, name, notes, data: parsed.data };
      const r = mode === "active" ? await reviseActiveRateCardAction(input) : await updateDraftAction(input);
      if (!r.ok) {
        const errs: Record<string, string> = {};
        for (const [k, v] of Object.entries(r.fieldErrors ?? {})) {
          if (k.startsWith("data.") && v?.[0]) errs[k.slice(5).replace(/\.(\d+)(?=\.|$)/g, "[$1]")] = v[0];
        }
        setErrors(errs);
        setFormError(r.error);
        return;
      }
      const next = "version" in r.data ? r.data : null;
      toast.success(
        next && next.version !== version
          ? `v${next.version} is now active (${next.changed} value(s) changed)`
          : `Saved (${r.data.changed} value(s) changed)`,
      );
      router.push(`/rates/${next ? next.id : id}`);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field>
            <FieldLabel htmlFor="notes">Notes</FieldLabel>
            <Textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          </Field>
        </CardContent>
      </Card>
      {formError ? (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}
      <RateCardTables
        data={data}
        onChange={onChange}
        compareTo={compareTo}
        errors={errors}
        onAddRow={(body) => setAdding({ body })}
        onRemoveRow={removeRow}
        onRenameCategory={(bodyType, category) => setRenaming({ bodyType, category })}
        onAddTier={setAddingTier}
        onRemoveTier={removeTier}
        usage={usage}
        onAddFee={setAddingFee}
        onRemoveFee={(service, key) => {
          setData((d) => removeAddOn(d, service, key));
          setErrors({});
        }}
        onAddBand={() => setAddingBand(true)}
        onRemoveBand={removeBand}
      />
      <AddFeeDialog
        service={addingFee}
        onOpenChange={(o) => !o && setAddingFee(null)}
        data={data}
        onAdd={(next, label) => {
          setData(next);
          toast.success(`Added ${label}. Staff can tick it on quotations once this card is active.`);
        }}
      />
      <AddBandDialog
        open={addingBand}
        onOpenChange={setAddingBand}
        data={data}
        onAdd={(next, index) => {
          setData(next);
          toast.success(`Added band ${index + 1}. Fill in its fees, then save.`);
        }}
      />
      <AddHourTierDialog
        service={addingTier}
        onOpenChange={(o) => !o && setAddingTier(null)}
        data={data}
        onAdd={(next, hours) => {
          setData(next);
          setErrors({});
          toast.success(`Added the ${hours}h tier. Fill in its prices, then save.`);
        }}
      />
      <RenameCategoryDialog
        key={renaming ? `${renaming.bodyType}_${renaming.category}` : "none"}
        target={renaming}
        onOpenChange={(o) => !o && setRenaming(null)}
        data={data}
        onRename={(next, label) => {
          setData(next);
          setErrors({});
          toast.success(`Renamed to ${label}.`);
        }}
      />
      <AddVehicleRowDialog
        key={adding?.body ?? "any"}
        initialBody={adding?.body}
        open={adding !== null}
        onOpenChange={(o) => !o && setAdding(null)}
        data={data}
        onAdd={(next, label) => {
          setData(next);
          toast.success(`Added ${label}. Fill in its prices, then save.`);
        }}
      />
      <div className="sticky bottom-0 flex items-center justify-end gap-3 border-t bg-background/95 py-3 backdrop-blur">
        <span className="text-sm text-muted-foreground">{unsaved ? `${unsaved} unsaved change(s)` : "No unsaved changes"}</span>
        <Button asChild variant="outline">
          <Link href={`/rates/${id}`}>Cancel</Link>
        </Button>
        <Button onClick={save} disabled={pending}>
          <SaveIcon />
          {pending ? "Saving…" : mode === "active" ? "Save & activate as new version" : "Save draft"}
        </Button>
      </div>
    </div>
  );
}
