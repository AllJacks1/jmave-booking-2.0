"use client";

import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { addAddOn, addDriverBand, type AddOnService } from "@/lib/pricing/add-ons";
import type { RateCardData } from "@/lib/pricing/rate-card";

const SERVICE_NAMES: Record<AddOnService, string> = { selfDrive: "Self-Drive", withDriver: "With Driver" };

function DialogShell({
  open,
  onOpenChange,
  title,
  description,
  error,
  submitLabel,
  onSubmit,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  error: string | null;
  submitLabel: string;
  onSubmit: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">{submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Add an optional fee (flat per booking) to a service's rules table. Staff tick it on the quotation. */
export function AddFeeDialog({
  service,
  onOpenChange,
  data,
  onAdd,
}: {
  /** The rules table the fee goes to; null = closed. */
  service: AddOnService | null;
  onOpenChange: (open: boolean) => void;
  data: RateCardData;
  onAdd: (next: RateCardData, label: string) => void;
}) {
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);

  function close(open: boolean) {
    if (!open) {
      setLabel("");
      setAmount("");
      setError(null);
    }
    onOpenChange(open);
  }

  function submit() {
    if (!service) return;
    const pesos = amount.trim() === "" ? null : Number(amount);
    if (pesos !== null && (!Number.isFinite(pesos) || pesos < 0)) return setError("Enter an amount of 0 or more.");
    const r = addAddOn(data, service, label, pesos === null ? null : Math.round(pesos * 100));
    if ("error" in r) return setError(r.error);
    onAdd(r.data, label.trim());
    close(false);
  }

  return (
    <DialogShell
      open={service !== null}
      onOpenChange={close}
      title={`Add ${service ? SERVICE_NAMES[service] : ""} fee`}
      description="An optional flat fee per booking. Staff tick it on the quotation form; it then adds one line with this amount."
      error={error}
      submitLabel="Add fee"
      onSubmit={submit}
    >
      <Field>
        <FieldLabel htmlFor="fee-label">Name</FieldLabel>
        <Input id="fee-label" value={label} maxLength={60} autoFocus placeholder="Airport fee" onChange={(e) => setLabel(e.target.value)} />
        <FieldDescription>Printed on the quotation as the line&apos;s name.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="fee-amount">Amount (₱ per booking)</FieldLabel>
        <Input id="fee-amount" inputMode="decimal" value={amount} placeholder="500" onChange={(e) => setAmount(e.target.value)} />
      </Field>
    </DialogShell>
  );
}

/** Add a With Driver driver-fee distance band. Its fees start blank. */
export function AddBandDialog({
  open,
  onOpenChange,
  data,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: RateCardData;
  onAdd: (next: RateCardData, index: number) => void;
}) {
  const [km, setKm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const bands = data.withDriver.driverFee.bandMaxKm;

  function close(o: boolean) {
    if (!o) {
      setKm("");
      setError(null);
    }
    onOpenChange(o);
  }

  function submit() {
    const r = addDriverBand(data, Number(km));
    if ("error" in r) return setError(r.error);
    onAdd(r.data, r.index);
    close(false);
  }

  return (
    <DialogShell
      open={open}
      onOpenChange={close}
      title="Add distance band"
      description={`Bands now go up to ${bands.join(", ")} km. The new band goes in its place by distance; fill in its 8h, 10h, 12h and 24h fees, then save.`}
      error={error}
      submitLabel="Add band"
      onSubmit={submit}
    >
      <Field>
        <FieldLabel htmlFor="band-km">Up to (km one way)</FieldLabel>
        <Input id="band-km" inputMode="numeric" value={km} autoFocus placeholder="400" onChange={(e) => setKm(e.target.value)} />
      </Field>
    </DialogShell>
  );
}
