import { AlertTriangleIcon, CheckCircle2Icon, XCircleIcon } from "lucide-react";
import { typeAvailabilityMessage, typeAvailabilityState, type TypeAvailability } from "@/lib/bookings/type-availability-format";
import { cn } from "@/lib/utils";

/** "3 of 5 free" (ok) / "1 of 5 free · pending: QTN-…" (warning) / "0 of 5 free" (error). */
export function TypeAvailabilityNote({ availability, className }: { availability: TypeAvailability | null; className?: string }) {
  if (!availability) return null;
  const state = typeAvailabilityState(availability);
  const Icon = state === "available" ? CheckCircle2Icon : state === "tight" ? AlertTriangleIcon : XCircleIcon;
  return (
    <p
      role="status"
      data-testid="type-availability-note"
      data-state={state}
      className={cn(
        "flex items-center gap-2 text-sm",
        state === "available" && "text-positive",
        state === "tight" && "text-warning",
        state === "none" && "text-destructive",
        className,
      )}
    >
      <Icon className="size-4 shrink-0" />
      {typeAvailabilityMessage(availability)}
    </p>
  );
}
