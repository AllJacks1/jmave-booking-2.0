/**
 * The client copy as HTML (share page + staff view). Same content as the PDF
 * (docs/reference/quote-documents.md); renders only `QuoteDoc` fields, which
 * hold no internal data.
 */
import Image from "next/image";
import { LessTag, Money as Amount } from "@/components/money";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PRICING_BASIS_LABELS, SERVICE_AREA_LABELS, SERVICE_LABELS, WD_PACKAGE_LABELS } from "@/lib/pricing";
import {
  combinedTotals,
  durationText,
  excessHourText,
  fmtDate,
  fmtDateTime,
  fmtPeso,
  fmtPhone,
  fmtTime,
  isDraft,
  mealNote,
  printedLabel,
  sdBreakdown,
  sdPayable,
  sdPayableLabel,
  totalsFor,
  tripAmount,
  tripExcessHours,
  tripRoute,
  tripSchedule,
  tripTitle,
  wdClientTotals,
  wdPayableLabel,
  type DocTrip,
  type QuoteDoc,
  type Totals,
} from "@/lib/quotes/document";
import {
  CLOSING,
  DEPOSIT_NOTE,
  ESTIMATE_NOTE,
  FOOTER,
  NIGHT_DIFF_TEXT,
  PACKAGE_DESCRIPTIONS,
  PAYABLE_NOTE,
  SD_CONFIRMED,
  SD_EMPHASIS,
  SD_PENDING,
  sdBookingInfo,
  validityHours,
  WD_CONFIRMED,
  WD_EMPHASIS,
  WD_PENDING,
  wdBookingInfo,
} from "@/lib/quotes/terms";
import { splitBold } from "@/lib/quotes/rich";
import type { ReactNode } from "react";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t-2 border-rule pt-2.5">
      <h2 className="label-caps text-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Grid({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="label-caps text-muted-foreground">{k}</dt>
          <dd className="font-semibold break-words">{v === null || v === undefined || v === "" ? "—" : v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Rows staff read aloud besides the totals: one size step above the fee lines. */
const MEDIUM = new Set(["Refundable security deposit", "Balance on release"]);

/** Totals block. `field` puts the named row on the yellow field (what the client pays in full). */
function Money({ rows, field }: { rows: Totals; field?: string }) {
  return (
    <dl className="ml-auto flex w-full max-w-md flex-col">
      {rows.map((t) =>
        t.label === field ? (
          <div
            key={t.label}
            className="mt-2 flex items-baseline justify-between gap-4 bg-brand px-3 py-3 text-brand-foreground"
            data-testid="doc-payable"
          >
            <dt className="text-base font-bold">{t.label}</dt>
            <dd className="font-display text-3xl leading-none">
              <Amount centavos={t.amount} />
            </dd>
          </div>
        ) : (
          <div
            key={t.label}
            className={cn(
              "flex items-baseline justify-between gap-4 border-t border-border px-3 py-1.5",
              t.strong ? "border-t-2 border-rule text-xl font-bold" : MEDIUM.has(t.label) ? "text-lg font-bold" : "text-sm",
            )}
          >
            <dt>{t.label}</dt>
            <dd>
              <Amount centavos={t.amount} />
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}

type Row = { label: string; remark: string; amount: number; muted?: boolean };

function Lines({ doc, rows }: { doc: Pick<QuoteDoc, "result">; rows?: Row[] }) {
  const r = doc.result;
  const list: Row[] = rows ?? [...r.lines, ...r.discounts].map((l) => ({ label: printedLabel(l, doc), remark: l.remark, amount: l.amount }));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-rule text-left text-muted-foreground">
            <th className="label-caps py-1.5 pr-2">Item</th>
            <th className="label-caps hidden py-1.5 pr-2 sm:table-cell">Remarks</th>
            <th className="label-caps py-1.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {list.map((l, i) => (
            <tr key={`${l.label}-${i}`} className={cn("border-b align-top", l.amount < 0 && "bg-negative-soft/60", l.muted && "text-muted-foreground")} data-testid="quote-line">
              <td className={cn("py-2 pr-2", l.muted ? "font-normal" : "font-medium")}>
                {l.amount < 0 ? <LessTag /> : null}
                {l.label}
                {l.remark ? <div className="text-xs text-muted-foreground sm:hidden">{l.remark}</div> : null}
              </td>
              <td className="hidden py-2 pr-2 text-xs text-muted-foreground sm:table-cell">{l.remark}</td>
              <td className={cn("py-2 text-right", l.muted ? "font-normal" : "font-semibold")}>
                <Amount centavos={l.amount} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Rich({ text, bold }: { text: string; bold: readonly string[] }) {
  return <>{splitBold(text, bold).map((p, i) => (p.bold ? <strong key={i}>{p.text}</strong> : p.text))}</>;
}

function Bullets({ items, bold = [] }: { items: string[]; bold?: readonly string[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {items.map((t) => (
        <li key={t}>
          <Rich text={t} bold={bold} />
        </li>
      ))}
    </ul>
  );
}

/** Reservation status: Draft, Pending, or Confirmed once the booking is confirmed. */
function Status({ doc, pending, confirmed, bold = [] }: { doc: QuoteDoc; pending: string; confirmed: string; bold?: readonly string[] }) {
  const ok = !isDraft(doc) && doc.reservationConfirmed === true;
  return (
    <>
      <Badge variant={ok ? "default" : "secondary"} className="w-fit" data-testid="reservation-status">
        {isDraft(doc) ? "Draft" : ok ? "Confirmed" : "Pending"}
      </Badge>
      <p className="text-sm">
        <Rich text={ok ? confirmed : pending} bold={ok ? [] : bold} />
      </p>
    </>
  );
}

/** Combined quotation: every trip with its price, then the totals of all trips. */
function CombinedSections({ doc, trips }: { doc: QuoteDoc; trips: DocTrip[] }) {
  const r = doc.result;
  const sd = r.service === "self_drive";
  const packages = [...new Set(trips.flatMap((t) => (t.result.service === "with_driver" ? [t.result.inputs.package] : [])))];
  return (
    <>
      <Section title={sd ? "Booking status" : "Reservation status"}>
        <Status doc={doc} pending={sd ? SD_PENDING : WD_PENDING} confirmed={sd ? SD_CONFIRMED : WD_CONFIRMED} bold={sd ? [] : WD_EMPHASIS} />
      </Section>
      <Section title="Client">
        <Grid items={[["Name", doc.clientName], ["Booking date", doc.issuedAt ? fmtDate(doc.issuedAt) : null]]} />
      </Section>
      {trips.map((t) => (
        <Section key={t.no} title={tripTitle(t)}>
          <div data-testid="doc-trip" className="flex flex-col gap-3">
            <Grid
              items={[
                ["Schedule", tripSchedule(t)],
                ["Car", t.vehicleLabel],
                ["Duration", durationText(t)],
                [sd ? "Authorized area of use" : "Route", tripRoute(t)],
                ...(t.result.service === "with_driver"
                  ? ([
                      ["Trip type", `${WD_PACKAGE_LABELS[t.result.inputs.package]} · ${PRICING_BASIS_LABELS[t.result.inputs.pricingBasis]}`],
                      ["Driver", [t.form.driverName || "To be assigned upon confirmation", t.form.driverContact].filter(Boolean).join(" · ")],
                      ...(t.form.itinerary ? [["Itinerary", t.form.itinerary]] : []),
                    ] as [string, ReactNode][])
                  : ([["CDW", t.result.inputs.withCdw ? "With CDW" : "Without CDW"]] as [string, ReactNode][])),
              ]}
            />
            {sd ? <Lines doc={t} /> : null}
            <Money rows={[{ label: `Trip ${t.no} total`, amount: tripAmount(t) }]} />
          </div>
        </Section>
      ))}
      <Section title="Total for all trips">
        <Money rows={combinedTotals(doc)} field={sd ? undefined : wdPayableLabel(doc)} />
        {mealNote(doc) ? <p className="text-sm text-muted-foreground">{mealNote(doc)}</p> : null}
      </Section>
      {r.service === "self_drive" ? (
        <Section title="Amounts payable">
          <p className="text-sm text-muted-foreground">{PAYABLE_NOTE}</p>
          <Money rows={[{ label: "Refundable security deposits", amount: r.payable.deposit }, ...(sdPayable(doc) ?? [])]} field="Total contract value" />
          <p className="text-sm text-muted-foreground">{DEPOSIT_NOTE}</p>
        </Section>
      ) : (
        <Section title="Supplemental charges (not included in the total)">
          <Grid
            items={[
              ["Excess hour", tripExcessHours(trips)],
              ["Night differential", NIGHT_DIFF_TEXT],
              ["Parking and toll fees", "Actual cost"],
              ["Incidental charges", "Actual cost"],
            ]}
          />
        </Section>
      )}
      <Section title="Booking information">
        <Bullets items={sd ? sdBookingInfo(validityHours(doc)) : wdBookingInfo(validityHours(doc))} bold={sd ? SD_EMPHASIS : []} />
      </Section>
      {packages.map((p) => (
        <Section key={p} title={`Package: ${PACKAGE_DESCRIPTIONS[p].title}`}>
          <p className="text-sm">{PACKAGE_DESCRIPTIONS[p].text}</p>
        </Section>
      ))}
    </>
  );
}

export function QuoteDocView({ doc }: { doc: QuoteDoc }) {
  const r = doc.result;
  const f = doc.form;
  const b = doc.business;
  const estimate = doc.kind === "quick" || !doc.number;
  const title = estimate ? "Rental Estimate" : r.service === "self_drive" ? "Self-Driven Rental Quotation" : "Quotation — With Driver";
  const hours = validityHours(doc);

  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-6 rounded-md bg-card p-5 text-card-foreground ring-1 ring-border sm:p-8" data-testid="quote-doc">
      <header className="flex flex-col justify-between gap-3 border-b-4 border-brand pb-4 sm:flex-row">
        <div className="flex items-center gap-3">
          <Image src="/brand/jmave-pin.png" alt="" width={32} height={42} className="h-10 w-auto" />
          <p className="font-display text-3xl leading-none uppercase">{b.name}</p>
        </div>
        <div className="text-sm text-muted-foreground sm:text-right">
          <p>{b.address}</p>
          <p>
            Mobile: {fmtPhone(b.mobile)} · Landline: {fmtPhone(b.landline)}
          </p>
          <p>Email: {b.email}</p>
        </div>
      </header>

      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-lg font-bold">{title}</h1>
        <p className="code-id font-display text-2xl leading-none" data-testid="quote-number">
          {doc.number ?? "ESTIMATE"}
        </p>
      </div>
      <div className="grid gap-3 rounded-sm bg-muted p-3 text-sm sm:grid-cols-3">
        <div>
          <p className="label-caps text-muted-foreground">Issued</p>
          <p className="font-semibold">{doc.issuedAt ? fmtDateTime(doc.issuedAt) : "—"}</p>
        </div>
        <div>
          <p className="label-caps text-muted-foreground">Valid until</p>
          <p className="font-semibold">{doc.validUntil ? fmtDateTime(doc.validUntil) : "—"}</p>
        </div>
        <div>
          <p className="label-caps text-muted-foreground">Booking consultant</p>
          <p className="font-semibold">{doc.consultantName ?? "—"}</p>
        </div>
      </div>

      {estimate ? (
        <>
          <Section title="Rental">
            <Grid
              items={[
                ...(doc.clientName ? ([["Client", doc.clientName]] as [string, ReactNode][]) : []),
                ["Service", SERVICE_LABELS[doc.service]],
                ["Vehicle", doc.vehicleLabel],
                ["Duration", durationText(doc)],
                [r.service === "self_drive" ? "Release" : "Start", fmtDateTime(doc.startAt)],
                [r.service === "self_drive" ? "Return" : "End", fmtDateTime(doc.endAt)],
                ["Destination", f.destination || f.dropoffPlace],
              ]}
            />
          </Section>
          <Section title="Charges">
            <Lines doc={doc} />
            <Money
              rows={[{ label: "Subtotal", amount: r.subtotal }, ...totalsFor(doc).filter((t) => t.label !== "Subtotal" && t.label !== "Sub total")]}
              field={r.service === "self_drive" ? sdPayableLabel(doc) : wdPayableLabel(doc)}
            />
          </Section>
          {r.service === "self_drive" && r.payable.deposit ? <p className="text-sm">Refundable security deposit upon release: {fmtPeso(r.payable.deposit)}</p> : null}
          <p className="rounded-sm bg-brand-soft px-3 py-2 text-sm">{ESTIMATE_NOTE}</p>
        </>
      ) : doc.trips ? (
        <CombinedSections doc={doc} trips={doc.trips} />
      ) : r.service === "self_drive" ? (
        <>
          <Section title="Booking status">
            <Status doc={doc} pending={SD_PENDING} confirmed={SD_CONFIRMED} />
          </Section>
          <Section title="Rental details">
            <Grid
              items={[
                ["Booking date", doc.issuedAt ? fmtDate(doc.issuedAt) : null],
                ["CDW", r.inputs.withCdw ? "With CDW" : "Without CDW"],
                ["Vehicle release date", fmtDate(doc.startAt)],
                ["Release time", fmtTime(doc.startAt)],
                ["Return date", fmtDate(doc.endAt)],
                ["Return time", fmtTime(doc.endAt)],
              ]}
            />
          </Section>
          <Section title="Vehicle details">
            <Grid
              items={[
                ["Car", doc.vehicleLabel],
                ["Car category", doc.categoryLabel ?? "Standard"],
                ["Time duration", durationText(doc)],
                ["Days", String(r.inputs.days)],
              ]}
            />
          </Section>
          <Section title="Client details">
            <Grid
              items={[
                ["Name", doc.clientName],
                ["Facebook", doc.clientFbName],
              ]}
            />
          </Section>
          <Section title="Authorized area of use">
            <Grid
              items={[
                ["From", f.areaFrom || "Davao City"],
                ["To", f.destination],
              ]}
            />
          </Section>
          <Section title="Detailed breakdown of charges">
            <Lines doc={doc} rows={(sdBreakdown(doc) ?? []).map((b) => ({ label: b.label, remark: b.remark, amount: b.amount ?? 0, muted: b.muted }))} />
            <Money rows={totalsFor(doc)} />
          </Section>
          {r.payable.deposit ? (
            <Section title="Deposit">
              <Money rows={[{ label: "Refundable security deposit", amount: r.payable.deposit }]} />
              <p className="text-sm text-muted-foreground">{DEPOSIT_NOTE}</p>
            </Section>
          ) : null}
          <Section title="Amounts payable">
            <p className="text-sm text-muted-foreground">{PAYABLE_NOTE}</p>
            <Money rows={sdPayable(doc) ?? []} field="Total contract value" />
          </Section>
          <Section title="Booking information">
            <Bullets items={sdBookingInfo(hours)} bold={SD_EMPHASIS} />
          </Section>
        </>
      ) : (
        <>
          <Section title="Reservation status">
            <Status doc={doc} pending={WD_PENDING} confirmed={WD_CONFIRMED} bold={WD_EMPHASIS} />
          </Section>
          <Grid
            items={[
              ["Booking date", doc.issuedAt ? fmtDate(doc.issuedAt) : null],
              ["Travel date", fmtDate(doc.startAt)],
            ]}
          />
          <Section title="Travel details">
            <Grid
              items={[
                ["Quotation no.", doc.number],
                ["Car", doc.vehicleLabel],
                ["Pricing basis", PRICING_BASIS_LABELS[r.inputs.pricingBasis]],
                ["Reserved package (consecutive hours)", `${r.hoursTier} hours`],
                ["Service area", SERVICE_AREA_LABELS[r.inputs.serviceArea]],
                ["Number of days", String(r.billingDays)],
                ["Trip type", WD_PACKAGE_LABELS[r.inputs.package]],
              ]}
            />
          </Section>
          <Section title="Trip details">
            <Grid
              items={[
                ["Pick-up place", f.pickupPlace],
                ["Drop-off place", f.dropoffPlace || f.destination],
                ["Pick-up date", fmtDate(doc.startAt)],
                ["Drop-off date", fmtDate(doc.endAt)],
                ["Pick-up time", fmtTime(doc.startAt)],
                ["Scheduled return time", fmtTime(doc.endAt)],
                ...(f.itinerary ? ([["Itinerary", f.itinerary]] as [string, ReactNode][]) : []),
              ]}
            />
          </Section>
          <Section title="Client and driver details">
            <Grid
              items={[
                ["Client name", doc.clientName],
                ["Driver name", f.driverName || "To be assigned upon confirmation"],
                ["Driver contact no.", f.driverContact],
              ]}
            />
          </Section>
          <Section title="Total">
            <Money rows={wdClientTotals(doc)} field={wdPayableLabel(doc)} />
            {mealNote(doc) ? <p className="text-sm text-muted-foreground">{mealNote(doc)}</p> : null}
          </Section>
          <Section title="Supplemental charges (not included in the total)">
            <Grid
              items={[
                ["Excess hour", excessHourText(doc, PRICING_BASIS_LABELS[r.inputs.pricingBasis])],
                ["Night differential", NIGHT_DIFF_TEXT],
                ["Parking and toll fees", "Actual cost"],
                ["Incidental charges", "Actual cost"],
              ]}
            />
          </Section>
          <Section title="Booking information">
            <Bullets items={wdBookingInfo(hours)} />
          </Section>
          <Section title={`Package: ${PACKAGE_DESCRIPTIONS[r.inputs.package].title}`}>
            <p className="text-sm">{PACKAGE_DESCRIPTIONS[r.inputs.package].text}</p>
          </Section>
        </>
      )}

      <div className="flex flex-col gap-2 text-sm">
        {!estimate ? (
          <Grid
            items={[
              ["Valid until", doc.validUntil ? fmtDateTime(doc.validUntil) : null],
              ["Your booking consultant", doc.consultantName],
            ]}
          />
        ) : null}
        <p>{CLOSING}</p>
      </div>
      <footer className="border-t pt-3 text-center text-xs text-muted-foreground">{FOOTER}</footer>
    </article>
  );
}
