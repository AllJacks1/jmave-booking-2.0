import { fmtPeso } from "@/lib/quotes/document";
import { cn } from "@/lib/utils";

/**
 * A peso amount from centavos. Negative amounts get a true minus sign and the
 * negative colour, so a discount never reads as a charge (colour is not the
 * only signal: the sign is always there).
 */
export function Money({ centavos, className }: { centavos: number; className?: string }) {
  const negative = centavos < 0;
  return (
    <span className={cn("whitespace-nowrap tabular-nums", negative && "text-negative", className)}>
      {negative ? `−${fmtPeso(-centavos)}` : fmtPeso(centavos)}
    </span>
  );
}

/** Small tag before a line that reduces the price. */
export function LessTag() {
  return (
    <span className="mr-1.5 inline-flex h-4 items-center rounded-sm border border-negative/50 px-1 align-[1px] text-[0.625rem] font-bold tracking-[0.08em] text-negative uppercase">
      Less
    </span>
  );
}
