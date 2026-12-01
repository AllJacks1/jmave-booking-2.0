import { Badge } from "@/components/ui/badge";
import { STATUS_LABELS, type EffectiveStatus } from "@/lib/quotes/document";
import { cn } from "@/lib/utils";

/** Same status, same look, everywhere (lists, headers, dashboard). The word always carries the meaning. */
const VARIANT: Record<EffectiveStatus, "ink" | "positive" | "warning" | "destructive" | "outline"> = {
  draft: "outline",
  issued: "ink",
  accepted: "positive",
  expired: "warning",
  lost: "destructive",
  cancelled: "outline",
};

export function QuoteStatusBadge({ status, kind }: { status: EffectiveStatus; kind?: "quick" | "formal" }) {
  if (kind === "quick")
    return (
      <Badge variant="outline" className="border-dashed">
        {status === "expired" ? "Estimate · expired" : "Estimate"}
      </Badge>
    );
  return (
    <Badge
      variant={VARIANT[status]}
      className={cn(status === "draft" && "border-dashed", status === "cancelled" && "text-muted-foreground line-through")}
      data-testid="quote-status"
    >
      {STATUS_LABELS[status]}
    </Badge>
  );
}
