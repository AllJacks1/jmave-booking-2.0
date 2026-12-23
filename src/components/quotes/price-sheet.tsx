/**
 * The price sheet: one layout for every priced quotation (editor, staff view).
 * Reads the engine's result only; it never adds or derives an amount.
 *
 * Hierarchy (DESIGN.md "Total ladder"): charge lines at body size, subtotal
 * small, Rental total large, payment rows medium, and the one amount the
 * client pays in full on the yellow field. Each total says what it is.
 */
import type { ReactNode } from "react";
import { LessTag, Money } from "@/components/money";
import { terminalFeePct } from "@/lib/pricing/types";
import { printedLabel, type QuoteDoc } from "@/lib/quotes/document";
import { cn } from "@/lib/utils";

export type SheetFact = { label: string; value: ReactNode; emphasis?: boolean };

type Result = QuoteDoc["result"];

export function ServiceBand({
  service,
  children,
  className,
}: {
  service: "self_drive" | "with_driver";
  children?: ReactNode;
  className?: string;
}) {
  const sd = service === "self_drive";
  return (
    <div
      className={cn(
        "flex min-h-12 items-center justify-between gap-3 px-5 py-2.5",
        sd ? "bg-brand text-brand-foreground" : "bg-ink text-ink-foreground",
        className,
      )}
      data-testid="service-band"
    >
      <p className="font-display text-2xl leading-none tracking-wide uppercase">{sd ? "Self-Drive" : "With Driver"}</p>
      {children ? <div className="flex items-center gap-2 text-sm font-semibold">{children}</div> : null}
    </div>
  );
}

/** What is being quoted, so staff can check it before reading any number. */
export function SheetFacts({ facts }: { facts: SheetFact[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-5 gap-y-3 border-b border-border bg-muted px-5 py-4" data-testid="sheet-facts">
      {facts.map((f) => (
        <div key={f.label} className={cn("min-w-0", f.emphasis && "col-span-2")}>
          <dt className="label-caps text-muted-foreground">{f.label}</dt>
          <dd className="mt-0.5 text-sm font-semibold break-words">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Note({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "brand" }) {
  return (
    <tr>
      <td colSpan={2} className={cn("px-5 pt-0 pb-2.5 text-xs", tone === "brand" ? "text-brand-foreground/80" : "text-muted-foreground")}>
        {children}
      </td>
    </tr>
  );
}

function Row({
  label,
  centavos,
  tier = "line",
  rule,
  sub,
}: {
  label: ReactNode;
  centavos: number;
  /** line: charge line; minor: subtotal / fee; major: a total staff quote aloud. */
  tier?: "line" | "minor" | "major" | "payment";
  rule?: "hair" | "heavy";
  /** Indented part of the row above (e.g. what makes up "Due today"). */
  sub?: boolean;
}) {
  return (
    <tr className={cn(rule === "heavy" ? "border-t-2 border-rule" : rule === "hair" ? "border-t border-border" : "")}>
      <th
        scope="row"
        className={cn(
          "px-5 text-left align-baseline font-normal",
          tier === "major" && "pt-3 pb-1 text-base font-bold",
          tier === "payment" && "pt-2.5 pb-1 text-sm font-semibold",
          tier === "minor" && "py-2 text-sm text-muted-foreground",
          tier === "line" && "py-2.5 text-sm font-medium",
          sub && "py-1 pl-9 text-[0.8125rem] font-normal text-muted-foreground",
        )}
      >
        {label}
      </th>
      <td
        className={cn(
          "pr-5 pl-3 text-right align-baseline",
          tier === "major" && "pt-3 pb-1 text-2xl font-bold",
          tier === "payment" && "pt-2.5 pb-1 text-lg font-bold",
          tier === "minor" && "py-2 text-sm text-muted-foreground",
          tier === "line" && "py-2.5 text-sm font-semibold",
          sub && "py-1 text-[0.8125rem] font-medium text-muted-foreground",
        )}
      >
        <Money centavos={centavos} className={sub || tier === "minor" ? "text-inherit" : undefined} />
      </td>
    </tr>
  );
}

function Payable({ label, centavos, note }: { label: string; centavos: number; note: string }) {
  return (
    <>
      <tr className="border-t-2 border-rule text-brand-foreground" data-testid="sheet-payable">
        <th scope="row" className="bg-brand px-5 pt-4 pb-1 text-left align-baseline text-base leading-tight font-bold">
          {label}
        </th>
        <td className="bg-brand pt-4 pr-5 pb-1 pl-3 text-right align-baseline">
          <Money centavos={centavos} className="font-display text-4xl leading-none" />
        </td>
      </tr>
      <tr>
        <td colSpan={2} className="bg-brand px-5 pt-0 pb-4 text-xs font-medium text-brand-foreground/80">
          {note}
        </td>
      </tr>
    </>
  );
}

function SectionHead({ children }: { children: ReactNode }) {
  return (
    <tr className="border-t-2 border-rule">
      <th colSpan={2} scope="colgroup" className="label-caps px-5 pt-3 pb-0.5 text-left text-muted-foreground">
        {children}
      </th>
    </tr>
  );
}

/** Charge lines then the total ladder. `extraLine` lets a caller add rows (rarely needed). */
export function PriceLadder({ result: r }: { result: Result }) {
  const doc = { result: r } as Pick<QuoteDoc, "result">;
  const lines = [...r.lines, ...r.discounts];
  return (
    <table className="w-full border-collapse" data-testid="price-ladder">
      <caption className="sr-only">Charges and totals</caption>
      <tbody>
        {lines.map((l, i) => {
          const less = l.amount < 0;
          return (
            <tr key={`${l.code}-${i}`} className={cn("border-t border-border first:border-t-0", less && "bg-negative-soft/60")} data-testid="sheet-line">
              <th scope="row" className="px-5 py-2.5 text-left align-baseline text-sm font-medium">
                {less ? <LessTag /> : null}
                {printedLabel(l, doc)}
                {l.remark ? <span className="block text-xs font-normal text-muted-foreground">{l.remark}</span> : null}
              </th>
              <td className="py-2.5 pr-5 pl-3 text-right align-baseline text-sm font-semibold">
                <Money centavos={l.amount} />
              </td>
            </tr>
          );
        })}
      </tbody>
      {r.service === "self_drive" ? (
        <tbody>
          {r.discounts.length ? <Row label="Subtotal (before discounts)" centavos={r.subtotal} tier="minor" rule="heavy" /> : null}
          {r.markup ? (
            <>
              <Row label={`Mark-up (${r.inputs.markupBps / 100}%)`} centavos={r.markup} tier="minor" rule={r.discounts.length ? "hair" : "heavy"} />
              <Note>Hidden from the client: folded into the rental line.</Note>
            </>
          ) : null}
          <Row label="Rental total" centavos={r.total} tier="major" rule={r.discounts.length || r.markup ? "hair" : "heavy"} />
          <Note>{r.markup ? "The rental price after discounts and mark-up." : "The rental price after discounts."}</Note>
          {r.standardRental !== null ? (
            <>
              <Row label="Standard rental (rate card)" centavos={r.standardRental} tier="minor" rule="hair" />
              <Note>For comparison only: the rental line uses the custom rate. Hidden from the client.</Note>
            </>
          ) : null}
          {r.withholdingTax ? (
            <>
              <Row label="Less 5% withholding tax" centavos={-r.withholdingTax} tier="minor" rule="hair" />
              <Note>The client withholds this and gives BIR Form 2307.</Note>
              <Row label="Rental payable" centavos={r.rentalPayable} tier="payment" rule="hair" />
            </>
          ) : null}
          {r.payable.terminalFees.rental ? <Row label={`Card fee on rental (${terminalFeePct(r.inputs)})`} centavos={r.payable.terminalFees.rental} tier="minor" rule="hair" /> : null}
          {r.payable.deposit ? (
            <>
              <Row label="Refundable deposit" centavos={r.payable.deposit} tier="payment" rule="hair" />
              <Note>Returned after the car is inspected.</Note>
            </>
          ) : null}
          <SectionHead>When the client pays</SectionHead>
          <Row label="Due today" centavos={r.payable.dueToday} tier="payment" />
          {r.payable.reservationFee ? <Row label="Reservation fee (today)" centavos={r.payable.reservationFee} sub /> : null}
          {r.payable.terminalFees.reservation ? <Row label="Card fee, reservation" centavos={r.payable.terminalFees.reservation} sub /> : null}
          {r.payable.deliveryFee ? <Row label="Delivery fee (today)" centavos={r.payable.deliveryFee} sub /> : null}
          {!r.payable.dueToday ? <Note>Nothing to collect today.</Note> : null}
          <Row label="Balance on release" centavos={r.payable.balanceOnRelease} tier="payment" rule="hair" />
          <Note>
            Collected when the car is released{r.payable.deposit ? ", deposit included" : ""}
            {r.payable.terminalFees.deposit ? ", with the card fee on the deposit" : ""}.
          </Note>
        </tbody>
      ) : (
        <tbody>
          <Row label="Sub total" centavos={r.subtotal} tier="minor" rule="heavy" />
          {r.terminalFees.rental ? <Row label={`Terminal fee ${terminalFeePct(r.inputs)} (card)`} centavos={r.terminalFees.rental} tier="minor" rule="hair" /> : null}
          {r.terminalFees.reservation ? <Row label={`Terminal fee ${terminalFeePct(r.inputs)} (reservation, card)`} centavos={r.terminalFees.reservation} tier="minor" rule="hair" /> : null}
          {r.markup ? (
            <>
              <Row label={`Mark-up (${r.inputs.markupBps / 100}%)`} centavos={r.markup} tier="minor" rule="hair" />
              <Note>Hidden from the client: folded into the rental line.</Note>
            </>
          ) : null}
          {r.withholdingTax ? (
            <>
              <Row label="Grand total" centavos={r.grandTotal} tier="minor" rule="hair" />
              <Row label="Less 2% withholding tax" centavos={-r.withholdingTax} tier="minor" rule="hair" />
              <Note>The client withholds this and gives BIR Form 2307.</Note>
            </>
          ) : null}
          <SectionHead>When the client pays</SectionHead>
          <Row label="Due today" centavos={r.payable.dueToday} tier="payment" />
          {r.payable.reservationFee ? <Row label="Reservation fee (today)" centavos={r.payable.reservationFee} sub /> : null}
          {!r.payable.dueToday ? <Note>Nothing to collect today.</Note> : null}
          <Row label="Balance on release" centavos={r.payable.balanceOnRelease} tier="payment" rule="hair" />
          <Note>Collected on the travel date.</Note>
        </tbody>
      )}
      <tbody>
        {r.service === "self_drive" ? (
          <Payable
            label="Total contract value"
            centavos={r.payable.totalContractValue}
            note={`${r.withholdingTax ? "Rental payable" : "Rental total"}${r.payable.deposit ? " + deposit" : ""}${hasCardFees(r) ? " + card fees" : ""}. Equals due today + balance on release.`}
          />
        ) : (
          <Payable
            label={r.withholdingTax ? "Amount payable" : "Grand total"}
            centavos={r.amountPayable}
            note="Equals due today + balance on release."
          />
        )}
      </tbody>
    </table>
  );
}

function hasCardFees(r: Extract<Result, { service: "self_drive" }>) {
  const f = r.payable.terminalFees;
  return Boolean(f.rental || f.reservation || f.deposit);
}
