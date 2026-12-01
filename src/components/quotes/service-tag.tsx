import { cn } from "@/lib/utils";

/** Self-Drive = yellow, With Driver = ink. Same pairing as the price sheet band. */
export function ServiceTag({ service, className }: { service: "self_drive" | "with_driver"; className?: string }) {
  const sd = service === "self_drive";
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-sm px-1.5 text-[0.6875rem] font-bold tracking-[0.06em] uppercase",
        sd ? "bg-brand text-brand-foreground" : "bg-ink text-ink-foreground",
        className,
      )}
    >
      {sd ? "Self-Drive" : "With Driver"}
    </span>
  );
}
