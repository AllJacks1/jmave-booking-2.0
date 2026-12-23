/**
 * Quotation client copies (docs/reference/quote-documents.md §1–§3), A4
 * portrait, rendered on request from the stored result. Content follows the
 * old CLIENTS COPY / CLIENTS COPY WDRIVER sheets; the look is the Davao Grid
 * PDF kit (./brand). Drafts print too, marked DRAFT. Server only.
 */
import "server-only";
import { Document, Page, renderToBuffer, Text, View } from "@react-pdf/renderer";
import { PRICING_BASIS_LABELS, SERVICE_AREA_LABELS, SERVICE_LABELS, WD_PACKAGE_LABELS } from "@/lib/pricing";
import {
  durationText,
  excessHourText,
  fmtDate,
  fmtDateTime,
  fmtPeso,
  fmtTime,
  isDraft,
  printedLabel,
  sdBreakdown,
  sdPayable,
  totalsFor,
  type QuoteDoc,
  type Totals,
  wdClientTotals,
  wdPayableLabel,
  mealNote,
  sdPayableLabel,
  combinedTotals,
  tripAmount,
  tripExcessHours,
  tripRoute,
  tripSchedule,
  tripTitle,
  type DocTrip,
} from "@/lib/quotes/document";
import {
  CLOSING,
  DEPOSIT_NOTE,
  DRAFT_NOTE,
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
import {
  Band,
  Bullets,
  C,
  ChargeTable,
  Chip,
  DocHead,
  DraftMark,
  Field,
  Fields,
  Footer,
  Ladder,
  Pair,
  Rich,
  s,
  Section,
  Strip,
  TripTable,
  type ChargeRow,
  type LadderRow,
} from "./brand";

/** Engine lines + discounts as table rows. */
export function engineRows(doc: Pick<QuoteDoc, "result">): ChargeRow[] {
  const r = doc.result;
  return [...r.lines, ...r.discounts].map((l) => ({ label: printedLabel(l, doc), remark: l.remark, amount: l.amount, less: l.amount < 0 }));
}

/** Map a totals list onto ladder tiers. `payable` names the row on yellow. */
function ladder(rows: Totals, payable: string | null, payment: string[] = []): LadderRow[] {
  return rows.map((t) => ({
    label: t.label,
    amount: t.amount,
    tier: t.label === payable ? "payable" : payment.includes(t.label) ? "payment" : t.strong ? "major" : "minor",
  }));
}

function Callout({ children, tone = "field" }: { children: string; tone?: "field" | "ink" }) {
  return (
    <View
      style={{ borderLeftWidth: 3, borderLeftColor: C.ink, backgroundColor: tone === "field" ? C.field : C.white, paddingVertical: 5, paddingHorizontal: 8, marginBottom: 10 }}
      wrap={false}
    >
      <Text style={{ fontWeight: 600 }}>{children}</Text>
    </View>
  );
}

function StatusBlock({ doc, pending, confirmed, emphasis, title }: { doc: QuoteDoc; pending: string; confirmed: string; emphasis: readonly string[]; title: string }) {
  const draft = isDraft(doc);
  const ok = !draft && doc.reservationConfirmed === true;
  return (
    <Section title={title} keep>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Chip tone={draft ? "draft" : ok ? "confirmed" : "pending"}>{draft ? "Draft" : ok ? "Confirmed" : "Pending"}</Chip>
        <Rich text={ok ? confirmed : pending} bold={emphasis} style={{ flex: 1 }} />
      </View>
    </Section>
  );
}

function ValidityAndConsultant({ doc }: { doc: QuoteDoc }) {
  return (
    <View wrap={false} style={{ marginTop: 2 }}>
      <View style={[s.grid, { borderTopWidth: 0.6, borderTopColor: C.hair, paddingTop: 6 }]}>
        <Field label="Quotation is valid until" value={doc.validUntil ? fmtDateTime(doc.validUntil) : isDraft(doc) ? "Set when issued" : null} />
        <Field label="Your booking consultant" value={doc.consultantName} />
      </View>
      <Text style={{ marginTop: 4, fontWeight: 600 }}>{CLOSING}</Text>
    </View>
  );
}

function code(doc: QuoteDoc): string {
  return doc.number ?? (isDraft(doc) ? "DRAFT" : "ESTIMATE");
}

// ---------------------------------------------------------------------------
// §1 Estimate
// ---------------------------------------------------------------------------

function EstimateBody({ doc }: { doc: QuoteDoc }) {
  const r = doc.result;
  const f = doc.form;
  const sd = r.service === "self_drive";
  const totals: Totals = [{ label: "Subtotal", amount: r.subtotal }, ...totalsFor(doc).filter((t) => t.label !== "Subtotal" && t.label !== "Sub total")];
  return (
    <>
      <Band tone={sd ? "yellow" : "ink"} title="Rental Estimate" sub={SERVICE_LABELS[doc.service]} code="ESTIMATE" />
      <Strip
        items={[
          ["Prepared", doc.issuedAt ? fmtDateTime(doc.issuedAt) : null],
          ["Valid until", doc.validUntil ? fmtDateTime(doc.validUntil) : null],
          ["Booking consultant", doc.consultantName],
        ]}
      />
      <Section title="Rental" keep>
        <Fields
          items={[
            ...(doc.clientName ? ([["Client", doc.clientName]] as [string, string][]) : []),
            ["Vehicle", doc.vehicleLabel],
            [sd ? "Release" : "Pick-up", fmtDateTime(doc.startAt)],
            [sd ? "Return" : "Drop-off", fmtDateTime(doc.endAt)],
            ["Duration", durationText(doc)],
            ["Destination", f.destination || f.dropoffPlace],
            ...(!sd ? ([["Pricing basis", PRICING_BASIS_LABELS[f.pricingBasis]]] as [string, string][]) : []),
          ]}
        />
      </Section>
      <Section title="Charges">
        <ChargeTable rows={engineRows(doc)} />
        <Ladder rows={ladder(totals, sd ? sdPayableLabel(doc) : wdPayableLabel(doc))} />
      </Section>
      {sd && r.payable.deposit > 0 ? <Text style={{ marginBottom: 8 }}>Refundable security deposit upon release: {fmtPeso(r.payable.deposit)}</Text> : null}
      <Callout>{ESTIMATE_NOTE}</Callout>
      <Text style={{ fontWeight: 600 }}>{CLOSING}</Text>
    </>
  );
}

// ---------------------------------------------------------------------------
// §2 Client copy — Self-Drive (old CLIENTS COPY)
// ---------------------------------------------------------------------------

function SelfDriveBody({ doc }: { doc: QuoteDoc }) {
  const r = doc.result;
  if (r.service !== "self_drive") return null;
  const f = doc.form;
  const rows: ChargeRow[] = (sdBreakdown(doc) ?? []).map((b) => ({ label: b.label, remark: b.remark, amount: b.amount ?? 0, less: b.less, muted: b.muted }));
  const payable = sdPayable(doc) ?? [];
  return (
    <>
      <Band tone="yellow" title="Self-Driven Rental Quotation" sub="Client copy" code={code(doc)} codeSub={isDraft(doc) ? "Not issued" : undefined} />
      {isDraft(doc) ? <Callout tone="ink">{DRAFT_NOTE}</Callout> : null}
      <StatusBlock doc={doc} title="Booking status" pending={SD_PENDING} confirmed={SD_CONFIRMED} emphasis={[]} />
      <Pair>
        <Section title="Rental details" keep>
          <Fields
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
        <Section title="Vehicle details" keep>
          <Fields
            items={[
              ["Car", doc.vehicleLabel],
              ["Car category", doc.categoryLabel ?? "Standard"],
              ["Time duration", durationText(doc)],
              ["Days", String(r.inputs.days)],
            ]}
          />
        </Section>
      </Pair>
      <Pair>
        <Section title="Client details" keep>
          <Fields
            items={[
              ["Name", doc.clientName],
              ["Facebook", doc.clientFbName],
            ]}
          />
        </Section>
        <Section title="Authorized area of use" keep>
          <Fields
            items={[
              ["From", f.areaFrom || "Davao City"],
              ["To", f.destination],
            ]}
          />
        </Section>
      </Pair>
      <Section title="Detailed breakdown of charges">
        <ChargeTable rows={rows} cols={["Charge", "Remarks", "Amount"]} />
        <Ladder rows={ladder(totalsFor(doc), null)} />
      </Section>
      <Pair keep>
        <Section title="Deposit" keep>
          <Ladder width="100%" rows={[{ label: "Refundable security deposit", amount: r.payable.deposit, tier: "payment" }]} />
          <Text style={[s.note, { marginTop: 4 }]}>{DEPOSIT_NOTE}</Text>
        </Section>
        <Section title="Amounts payable" keep>
          <Text style={[s.note, { marginBottom: 2 }]}>{PAYABLE_NOTE}</Text>
          <Ladder
            width="100%"
            rows={payable.map((t) => ({
              label: t.label,
              amount: t.amount,
              tier: t.label === "Total contract value" ? "payable" : t.label === "Balance on release" ? "payment" : "minor",
              note: t.label === "Balance on release" ? "Net of reservation and delivery fees" : t.label === "Total contract value" ? "Equals due today + balance on release" : undefined,
            }))}
          />
        </Section>
      </Pair>
      <Section title="Booking information">
        <Bullets items={sdBookingInfo(validityHours(doc))} bold={SD_EMPHASIS} />
      </Section>
      <ValidityAndConsultant doc={doc} />
    </>
  );
}

// ---------------------------------------------------------------------------
// §3 Client copy — With Driver (old CLIENTS COPY WDRIVER)
// ---------------------------------------------------------------------------

function WithDriverBody({ doc }: { doc: QuoteDoc }) {
  const r = doc.result;
  if (r.service !== "with_driver") return null;
  const f = doc.form;
  const pkg = PACKAGE_DESCRIPTIONS[r.inputs.package];
  const meal = mealNote(doc);
  const basis = PRICING_BASIS_LABELS[r.inputs.pricingBasis];
  return (
    <>
      <Band tone="ink" title="Quotation" sub="With driver · client copy" code={code(doc)} codeSub={isDraft(doc) ? "Not issued" : undefined} />
      {isDraft(doc) ? <Callout tone="ink">{DRAFT_NOTE}</Callout> : null}
      <StatusBlock doc={doc} title="Reservation status" pending={WD_PENDING} confirmed={WD_CONFIRMED} emphasis={WD_EMPHASIS} />
      <Strip
        items={[
          ["Booking date", doc.issuedAt ? fmtDate(doc.issuedAt) : null],
          ["Travel date", fmtDate(doc.startAt)],
          ["Quotation number", code(doc)],
        ]}
      />
      <Section title="Travel details" keep>
        <Fields
          cols={3}
          items={[
            ["Car", doc.vehicleLabel],
            ["Pricing basis", basis],
            ["Reserved package (consecutive hours)", `${r.hoursTier} hours`],
            ["Service area", SERVICE_AREA_LABELS[r.inputs.serviceArea]],
            ["Number of days", String(r.billingDays)],
            ["Trip type", WD_PACKAGE_LABELS[r.inputs.package]],
          ]}
        />
      </Section>
      <Section title="Trip details" keep>
        <Fields
          cols={2}
          items={[
            ["Pick-up", f.pickupPlace],
            ["Drop-off", f.dropoffPlace || f.destination],
            ["Pick-up date", fmtDate(doc.startAt)],
            ["Drop-off date", fmtDate(doc.endAt)],
            ["Pick-up time", fmtTime(doc.startAt)],
            ["Scheduled return time", fmtTime(doc.endAt)],
          ]}
        />
        {f.itinerary ? <Field width="100%" label="Itinerary" value={f.itinerary} /> : null}
      </Section>
      <Pair>
        <Section title="Client details" keep>
          <Fields cols={1} items={[["Name", doc.clientName]]} />
        </Section>
        <Section title="Driver details" keep>
          <Fields
            items={[
              ["Name", f.driverName || "To be assigned upon confirmation"],
              ["Contact no.", f.driverContact],
            ]}
          />
        </Section>
      </Pair>
      {/* Totals only, no charge lines: the old CLIENTS COPY WDRIVER showed none. */}
      <Section title="Total" keep>
        <Ladder rows={ladder(wdClientTotals(doc), wdPayableLabel(doc))} />
        {meal ? <Text style={[s.note, { marginTop: 4 }]}>{meal}</Text> : null}
      </Section>
      <Section title="Supplemental charges" right="Not included in the total" keep>
        <Fields
          items={[
            ["Excess hour", excessHourText(doc, basis)],
            ["Night differential", NIGHT_DIFF_TEXT],
            ["Parking and toll fees", "Actual cost"],
            ["Incidental charges", "Actual cost"],
          ]}
        />
      </Section>
      <Section title="Booking information">
        <Bullets items={wdBookingInfo(validityHours(doc))} />
      </Section>
      <Section title={`Package: ${pkg.title}`} keep>
        <Text>{pkg.text}</Text>
      </Section>
      <ValidityAndConsultant doc={doc} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Client copy of a combined quotation (several trips), both services
// ---------------------------------------------------------------------------

/** What each trip row says about the vehicle: car, and With Driver the package. */
export function tripVehicle(t: DocTrip): string {
  const r = t.result;
  return r.service === "with_driver" ? `${t.vehicleLabel} · ${durationText(t)} · ${PRICING_BASIS_LABELS[r.inputs.pricingBasis]}` : `${t.vehicleLabel} · ${durationText(t)}${r.inputs.withCdw ? " · CDW" : ""}`;
}

export const tripRows = (trips: readonly DocTrip[], amounts: boolean) =>
  trips.map((t) => ({ trip: String(t.no), schedule: tripSchedule(t), vehicle: tripVehicle(t), route: tripRoute(t), ...(amounts ? { amount: tripAmount(t) } : {}) }));

/** Self-Drive charges, one table per trip. */
export function TripCharges({ trips }: { trips: readonly DocTrip[] }) {
  return (
    <>
      {trips.map((t) => (
        <View key={t.no} style={{ marginBottom: 6 }}>
          <ChargeTable rows={engineRows(t)} cols={[tripTitle(t), "Remarks", "Amount"]} />
          <Ladder rows={[{ label: `Trip ${t.no} total`, amount: tripAmount(t), tier: "payment" }]} />
        </View>
      ))}
    </>
  );
}

function CombinedBody({ doc, trips }: { doc: QuoteDoc; trips: DocTrip[] }) {
  const r = doc.result;
  const sd = r.service === "self_drive";
  const meal = mealNote(doc);
  const packages = [...new Set(trips.flatMap((t) => (t.result.service === "with_driver" ? [t.result.inputs.package] : [])))];
  const itineraries = trips.filter((t) => !sd && t.form.itinerary);
  const drivers = trips.filter((t) => !sd && t.form.driverName);
  return (
    <>
      <Band
        tone={sd ? "yellow" : "ink"}
        title={sd ? "Self-Driven Rental Quotation" : "Quotation"}
        sub={`${sd ? "" : "With driver · "}${trips.length} trips · client copy`}
        code={code(doc)}
        codeSub={isDraft(doc) ? "Not issued" : undefined}
      />
      {isDraft(doc) ? <Callout tone="ink">{DRAFT_NOTE}</Callout> : null}
      <StatusBlock doc={doc} title={sd ? "Booking status" : "Reservation status"} pending={sd ? SD_PENDING : WD_PENDING} confirmed={sd ? SD_CONFIRMED : WD_CONFIRMED} emphasis={sd ? [] : WD_EMPHASIS} />
      <Strip
        items={[
          ["Client", doc.clientName],
          ["Booking date", doc.issuedAt ? fmtDate(doc.issuedAt) : null],
          ["Quotation number", code(doc)],
        ]}
      />
      <Section title="Trips">
        <TripTable rows={tripRows(trips, !sd)} />
        {itineraries.map((t) => (
          <Field key={t.no} width="100%" style={{ marginTop: 6 }} label={`Trip ${t.no} itinerary`} value={t.form.itinerary} />
        ))}
        {drivers.map((t) => (
          <Field key={t.no} width="100%" style={{ marginTop: 6 }} label={`Trip ${t.no} driver`} value={[t.form.driverName, t.form.driverContact].filter(Boolean).join(" · ")} />
        ))}
      </Section>
      {sd ? (
        <Section title="Detailed breakdown of charges">
          <TripCharges trips={trips} />
        </Section>
      ) : null}
      <Section title="Total for all trips" keep>
        <Ladder rows={ladder(combinedTotals(doc), sd ? null : wdPayableLabel(doc))} />
        {meal ? <Text style={[s.note, { marginTop: 4 }]}>{meal}</Text> : null}
      </Section>
      {r.service === "self_drive" ? (
        <Section title="Amounts payable" keep>
          <Text style={[s.note, { marginBottom: 2 }]}>{PAYABLE_NOTE}</Text>
          <Ladder
            rows={[
              { label: "Refundable security deposits", amount: r.payable.deposit, tier: "minor" as const },
              ...(sdPayable(doc) ?? []).map((t) => ({
                label: t.label,
                amount: t.amount,
                tier: t.label === "Total contract value" ? ("payable" as const) : t.label === "Balance on release" ? ("payment" as const) : ("minor" as const),
                note: t.label === "Balance on release" ? "All trips; settled per trip as each vehicle is released" : undefined,
              })),
            ]}
          />
          <Text style={[s.note, { marginTop: 4 }]}>{DEPOSIT_NOTE}</Text>
        </Section>
      ) : (
        <Section title="Supplemental charges" right="Not included in the total" keep>
          <Fields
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
        <Bullets items={sd ? sdBookingInfo(validityHours(doc)) : wdBookingInfo(validityHours(doc))} bold={sd ? SD_EMPHASIS : undefined} />
      </Section>
      {packages.map((p) => (
        <Section key={p} title={`Package: ${PACKAGE_DESCRIPTIONS[p].title}`} keep>
          <Text>{PACKAGE_DESCRIPTIONS[p].text}</Text>
        </Section>
      ))}
      <ValidityAndConsultant doc={doc} />
    </>
  );
}

export function QuotationPdf({ doc }: { doc: QuoteDoc }) {
  const title = doc.number ?? (isDraft(doc) ? "Draft quotation" : "Rental Estimate");
  const b = doc.business;
  return (
    <Document title={title} author={b.name} creator={b.name} producer={b.name}>
      <Page size="A4" style={s.page}>
        {isDraft(doc) ? <DraftMark /> : null}
        <DocHead business={b} />
        {doc.kind === "quick" ? <EstimateBody doc={doc} /> : doc.trips ? <CombinedBody doc={doc} trips={doc.trips} /> : doc.service === "self_drive" ? <SelfDriveBody doc={doc} /> : <WithDriverBody doc={doc} />}
        <Footer text={doc.kind === "quick" ? ESTIMATE_NOTE : FOOTER} left={`${b.name} · ${code(doc)}`} />
      </Page>
    </Document>
  );
}

export async function renderQuotationPdf(doc: QuoteDoc): Promise<Buffer> {
  return renderToBuffer(<QuotationPdf doc={doc} />);
}
