"use client";

import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FUEL_TYPE_LABELS } from "@/lib/fleet/schema";
import { vehicleCatalog } from "@/lib/pricing/catalog";
import type { RateCardData } from "@/lib/pricing/rate-card";
import { FUEL_TYPES, type FuelType } from "@/lib/pricing/types";
import { addVehicleRow, type NewVehicleRow } from "@/lib/pricing/vehicle-rows";

const selectClass = "h-9 w-full rounded-md border bg-background px-2 text-sm";

/**
 * Add a vehicle row to the card being edited: a category on a body type
 * (Van Premium) or a new body type (Coaster). Prices start blank or as a
 * copy of an existing row; the editor saves them with the rest of the card.
 */
export function AddVehicleRowDialog({
  open,
  onOpenChange,
  data,
  onAdd,
  initialBody,
}: {
  /** Body type preselected for a new category. */
  initialBody?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: RateCardData;
  onAdd: (next: RateCardData, label: string) => void;
}) {
  const catalog = vehicleCatalog(data);
  const [kind, setKind] = useState<NewVehicleRow["kind"]>("category");
  const [bodyType, setBodyType] = useState(initialBody ?? catalog.bodies[0]?.key ?? "");
  const [label, setLabel] = useState("");
  const [fuel, setFuel] = useState<FuelType>("gasoline");
  const [copyFrom, setCopyFrom] = useState("");
  const [error, setError] = useState<string | null>(null);

  const body = catalog.bodies.find((b) => b.key === bodyType);
  const preview = kind === "category" ? `${body?.label ?? ""} ${label.trim()}`.trim() : label.trim();

  function reset() {
    setKind("category");
    setLabel("");
    setCopyFrom("");
    setError(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const row: NewVehicleRow =
      kind === "category"
        ? { kind, bodyType, label, copyFrom: copyFrom || null }
        : { kind, label, defaultFuel: fuel, copyFrom: copyFrom || null };
    const r = addVehicleRow(data, row);
    if ("error" in r) return setError(r.error);
    onAdd(r.data, preview);
    reset();
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Add vehicle row</DialogTitle>
            <DialogDescription>
              The row appears in every vehicle table of this card. Fill in its prices, then save the card.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="What to add">
            {(
              [
                ["category", "Category of a body type", "e.g. Van Premium"],
                ["body", "New body type", "e.g. Coaster"],
              ] as const
            ).map(([k, title, hint]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={`rounded-md border p-3 text-left text-sm ${kind === k ? "border-primary bg-brand-soft" : "hover:bg-muted"}`}
              >
                <span className="block font-medium">{title}</span>
                <span className="text-xs text-muted-foreground">{hint}</span>
              </button>
            ))}
          </div>

          {kind === "category" ? (
            <Field>
              <FieldLabel htmlFor="row-body">Body type</FieldLabel>
              <select id="row-body" className={selectClass} value={bodyType} onChange={(e) => setBodyType(e.target.value)}>
                {catalog.bodies.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.label}
                  </option>
                ))}
              </select>
              {body?.baseRow && body.categories.length === 0 ? (
                <FieldDescription>{body.label} keeps its own row as “Standard”; cars without a category stay on it.</FieldDescription>
              ) : null}
            </Field>
          ) : null}

          <Field>
            <FieldLabel htmlFor="row-label">{kind === "category" ? "Category name" : "Body type name"}</FieldLabel>
            <Input
              id="row-label"
              value={label}
              maxLength={40}
              autoFocus
              placeholder={kind === "category" ? "Premium" : "Coaster"}
              onChange={(e) => setLabel(e.target.value)}
            />
            {preview ? <FieldDescription>Shown as “{preview}”.</FieldDescription> : null}
          </Field>

          {kind === "body" ? (
            <Field>
              <FieldLabel htmlFor="row-fuel">Default fuel</FieldLabel>
              <select id="row-fuel" className={selectClass} value={fuel} onChange={(e) => setFuel(e.target.value as FuelType)}>
                {FUEL_TYPES.map((f) => (
                  <option key={f} value={f}>
                    {FUEL_TYPE_LABELS[f]}
                  </option>
                ))}
              </select>
              <FieldDescription>Priced when a quotation has no specific vehicle.</FieldDescription>
            </Field>
          ) : null}

          <Field>
            <FieldLabel htmlFor="row-copy">Start prices from</FieldLabel>
            <select id="row-copy" className={selectClass} value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              <option value="">Blank (type every price)</option>
              {catalog.rows.map((r) => (
                <option key={r.key} value={r.key}>
                  Copy of {r.label}
                </option>
              ))}
            </select>
            {kind === "body" && copyFrom ? (
              <FieldDescription>Body-type tables (vehicle class, hourly, long-term, excess hour) copy that row&apos;s body type.</FieldDescription>
            ) : null}
          </Field>

          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">Add row</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
