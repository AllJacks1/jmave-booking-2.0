/**
 * Formal quotation PDF, Self-Drive and With Driver: a cover letter with a
 * conforme block, then Annex A "Vehicle Rental Proposal" (customer, booking
 * details, schedule, rates with the total in words, notes, numbered
 * remarks). Structure from the formal quotation J-MaVe sends to corporate
 * clients; look from the Davao Grid PDF kit. Server only.
 */
import "server-only";
import { Document, Page, renderToBuffer, Text, View } from "@react-pdf/renderer";
import { PRICING_BASIS_LABELS, SERVICE_AREA_LABELS, SERVICE_LABELS, WD_PACKAGE_LABELS } from "@/lib/pricing";
import {
  durationText,
  excessHourText,
  fmtDate,
  fmtDateTime,
  fmtLongDate,
  fmtPeso,
  fmtPhone,
  fmtTime,
  isDraft,
  printedLabel,
  sdPayable,
  AMOUNT_PAYABLE_LABEL,
  clientResult,
  totalsFor,
  type QuoteDoc,
  wdClientTotals,
  wdDailyRate,
  combinedTotals,
  tripExcessHours,
  WHT_LABEL,
  type DocTrip,
} from "@/lib/quotes/document";
import type { ProposalDoc } from "@/lib/quotes/proposal";
import {
  ANNEX_GREETING,
  DRAFT_NOTE,
  NIGHT_DIFF_TEXT,
  PACKAGE_DESCRIPTIONS,
  PROPOSAL_ACCEPT,
  PROPOSAL_BACKGROUND,
  PROPOSAL_INTRO,
  PROPOSAL_SIGNOFF,
  PROPOSAL_THANKS,
  proposalRemarks,
} from "@/lib/quotes/terms";
import { pesosInWords } from "@/lib/quotes/words";
import { addDaysToKey, manilaDateKey, manilaToUtc } from "@/lib/time";
import {
  Band,
  Bullets,
  C,
  ChargeTable,
  DocHead,
  DraftMark,
  Field,
  Fields,
  Footer,
  Ladder,
  s,
  Section,
  Signature,
  Strip,
  TripTable,
  type ChargeRow,
  type LadderRow,
} from "./brand";
import { TripCharges, tripRows } from "./quotation";

/** The schedule table prints at most this many day rows. */
const MAX_DAY_ROWS = 31;

function code(doc: QuoteDoc) {
  return doc.number ?? "DRAFT";
}

function addresseeName(p: ProposalDoc) {
  return p.to.contactName ?? "Sir/Madam";
}

function vehicleCategory(doc: QuoteDoc): string {
  const r = doc.result;
  const body = doc.categoryLabel ? `${doc.bodyLabel} ${doc.categoryLabel}` : doc.bodyLabel;
  return r.service === "with_driver" ? `${body} · ${PRICING_BASIS_LABELS[r.inputs.pricingBasis]} · with driver` : `${body} · Self-drive`;
}

// ---------------------------------------------------------------------------
// Page 1: cover letter
// ---------------------------------------------------------------------------

/** A letter paragraph (fontSize with lineHeight: see brand.tsx). */
function P({ children }: { children: string }) {
  return <Text style={{ marginBottom: 9, fontSize: 9.5, lineHeight: 1.45 }}>{children}</Text>;
}

function Letter({ p }: { p: ProposalDoc }) {
  const { doc, to } = p;
  const b = doc.business;
  return (
    <View style={{ fontSize: 9.5 }}>
      <Text style={{ marginBottom: 14 }}>{fmtLongDate(doc.issuedAt ?? new Date())}</Text>
      <View style={{ marginBottom: 14 }}>
        <Text style={{ fontWeight: 800, textTransform: "uppercase" }}>{to.company ?? to.contactName ?? "—"}</Text>
        {to.company && to.contactName ? <Text>Attn: {[to.contactName, to.designation].filter(Boolean).join(", ")}</Text> : null}
        {to.address ? <Text style={{ maxWidth: 260 }}>{to.address}</Text> : null}
      </View>
      <View style={{ borderLeftWidth: 3, borderLeftColor: doc.service === "self_drive" ? C.yellow : C.ink, paddingLeft: 8, marginBottom: 14 }}>
        <Text style={s.label}>Subject</Text>
        <Text style={{ fontWeight: 700 }}>
          Vehicle rental proposal — {SERVICE_LABELS[doc.service]} · {code(doc)}
        </Text>
      </View>
      <Text style={{ marginBottom: 9 }}>Dear {addresseeName(p)},</Text>
      <Text style={{ marginBottom: 9 }}>Greetings!</Text>
      <P>{PROPOSAL_INTRO}</P>
      <P>{PROPOSAL_BACKGROUND}</P>
      <P>{PROPOSAL_ACCEPT}</P>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 26 }} wrap={false}>
        <View style={{ width: "42%" }}>
          <Text style={{ marginBottom: 6 }}>Sincerely,</Text>
          <Signature caption="Booking Consultant" name={doc.consultantName} />
          <Text style={{ marginTop: 4, fontWeight: 700 }}>{b.legalName || b.name}</Text>
        </View>
        <View style={{ width: "42%" }}>
          <Text style={{ marginBottom: 6, fontWeight: 700 }}>CONFORME:</Text>
          <Signature caption="Signature over printed name" />
          <View style={{ flexDirection: "row", marginTop: 10, alignItems: "flex-end" }}>
            <Text style={{ width: 62 }}>Designation:</Text>
            <View style={{ flex: 1, borderBottomWidth: 0.8, borderBottomColor: C.ink, height: 12 }}>
              {to.designation ? <Text style={{ fontWeight: 600 }}>{to.designation}</Text> : null}
            </View>
          </View>
          <View style={{ flexDirection: "row", marginTop: 8, alignItems: "flex-end" }}>
            <Text style={{ width: 62 }}>Date signed:</Text>
            <View style={{ flex: 1, borderBottomWidth: 0.8, borderBottomColor: C.ink, height: 12 }} />
          </View>
        </View>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Annex A: Vehicle Rental Proposal
// ---------------------------------------------------------------------------

function ScheduleWithDriver({ doc }: { doc: QuoteDoc }) {
  const r = doc.result;
  if (r.service !== "with_driver") return null;
  const firstKey = manilaDateKey(doc.startAt);
  const days = r.billingDays;
  const shown = Math.min(days, MAX_DAY_ROWS);
  const unit = doc.vehicleName ?? "To be assigned upon confirmation";
  const time = `${fmtTime(doc.startAt)} – ${fmtTime(doc.endAt)}`;
  const W = ["10%", "24%", "22%", "22%", "22%"];
  const head = ["Day", "Travel date", "Vehicle requirement", "Assigned unit", "Time"];
  return (
    <View>
      <View style={s.th}>
        {head.map((h, i) => (
          <Text key={h} style={[s.thText, { width: W[i] }]}>
            {h}
          </Text>
        ))}
      </View>
      {Array.from({ length: shown }, (_, i) => {
        const date = manilaToUtc(addDaysToKey(firstKey, i), "12:00");
        return (
          <View key={i} style={s.tr} wrap={false}>
            <Text style={{ width: W[0], fontWeight: 700 }}>Day {i + 1}</Text>
            <Text style={{ width: W[1] }}>{fmtDate(date)}</Text>
            <Text style={{ width: W[2] }}>1 {doc.bodyLabel} unit</Text>
            <Text style={{ width: W[3], paddingRight: 4 }}>{unit}</Text>
            <Text style={{ width: W[4] }}>{time}</Text>
          </View>
        );
      })}
      {days > shown ? <Text style={[s.note, { marginTop: 3 }]}>… and {days - shown} more days on the same schedule.</Text> : null}
      {doc.form.itinerary ? <Field width="100%" style={{ marginTop: 6 }} label="Itinerary" value={doc.form.itinerary} /> : null}
    </View>
  );
}

/**
 * With Driver rates as the formal quotation J-MaVe sends prints them: one row
 * per travel day with that day's rate, no charge breakdown. Falls back to one
 * row for the whole trip when the sub total does not split evenly by day.
 */
function wdDayRows(doc: Pick<QuoteDoc, "result" | "startAt">): ChargeRow[] {
  const r = doc.result;
  if (r.service !== "with_driver") return [];
  const basis = `${SERVICE_AREA_LABELS[r.inputs.serviceArea]} rate · ${r.hoursTier} hrs · ${PRICING_BASIS_LABELS[r.inputs.pricingBasis]}`;
  const daily = wdDailyRate(doc);
  const days = r.billingDays;
  if (daily === null) {
    const last = manilaToUtc(addDaysToKey(manilaDateKey(doc.startAt), days - 1), "12:00");
    const label = days === 1 ? fmtLongDate(doc.startAt) : `${fmtLongDate(doc.startAt)} – ${fmtLongDate(last)} (${days} days)`;
    return [{ label, remark: basis, amount: clientResult(r).subtotal, less: false }];
  }
  const firstKey = manilaDateKey(doc.startAt);
  const shown = Math.min(days, MAX_DAY_ROWS);
  const rows: ChargeRow[] = Array.from({ length: shown }, (_, i) => ({
    label: `${fmtLongDate(manilaToUtc(addDaysToKey(firstKey, i), "12:00"))}${days > 1 ? ` (Day ${i + 1})` : ""}`,
    remark: basis,
    amount: daily,
    less: false,
  }));
  if (days > shown) {
    const rest = days - shown;
    rows.push({ label: `Days ${shown + 1}–${days} (${rest} days at ${fmtPeso(daily)} each)`, remark: basis, amount: daily * rest, less: false });
  }
  return rows;
}

function rates(doc: QuoteDoc): LadderRow[] {
  const r = doc.result;
  if (r.service === "with_driver") {
    // Sub total only when something (discount, card fee) sits between it and the total rent.
    // Mark-up is already folded into the sub total (clientResult).
    const totals = wdClientTotals(doc);
    const g = totals.findIndex((t) => t.label === "Grand total");
    const between = totals.slice(1, g).map((t) => ({ label: t.label, amount: t.amount, tier: "minor" as const }));
    const sub = totals[0].amount;
    if (!r.withholdingTax) {
      return [
        ...(between.length ? [{ label: "Sub total", amount: sub, tier: "minor" as const }, ...between] : []),
        { label: "Total rent", amount: r.grandTotal, tier: "payable" as const, note: `(${pesosInWords(r.grandTotal)})` },
      ];
    }
    return [
      ...(between.length ? [{ label: "Sub total", amount: sub, tier: "minor" as const }, ...between] : []),
      { label: "Total rent", amount: r.grandTotal, tier: "major" as const },
      { label: WHT_LABEL, amount: -r.withholdingTax, tier: "minor" as const },
      { label: AMOUNT_PAYABLE_LABEL, amount: r.amountPayable, tier: "payable" as const, note: `(${pesosInWords(r.amountPayable)})` },
    ];
  }
  const out: LadderRow[] = (doc.trips ? combinedTotals(doc) : totalsFor(doc)).map((t) => ({ label: t.label, amount: t.amount, tier: t.strong ? ("major" as const) : ("minor" as const) }));
  if (r.payable.deposit) out.push({ label: doc.trips ? "Refundable security deposits" : "Refundable security deposit", amount: r.payable.deposit, tier: "payment" });
  const tcv = (sdPayable(doc) ?? []).find((t) => t.label === "Total contract value");
  if (tcv) out.push({ label: "Total contract value", amount: tcv.amount, tier: "payable", note: `(${pesosInWords(tcv.amount)})` });
  return out;
}

/** With Driver rates of a combined quotation: the day rows of every trip, named by trip. */
function tripDayRows(trips: readonly DocTrip[]): ChargeRow[] {
  return trips.flatMap((t) => wdDayRows(t).map((row) => ({ ...row, label: `Trip ${t.no} · ${row.label}`, remark: `${t.bodyLabel}${t.categoryLabel ? ` ${t.categoryLabel}` : ""} · ${row.remark}` })));
}

function Annex({ p }: { p: ProposalDoc }) {
  const { doc, to } = p;
  const r = doc.result;
  const trips = doc.trips;
  const packages = [...new Set((trips ?? [doc]).flatMap((t) => (t.result.service === "with_driver" ? [t.result.inputs.package] : [])))];
  const wd = r.service === "with_driver";
  const f = doc.form;
  const lines = [...r.lines, ...r.discounts].map((l) => ({ label: printedLabel(l, doc), remark: l.remark, amount: l.amount, less: l.amount < 0 }));
  return (
    <>
      <Band
        tone={wd ? "ink" : "yellow"}
        title="Vehicle Rental Proposal"
        sub={`Annex A · ${to.company ?? to.contactName ?? SERVICE_LABELS[doc.service]}`}
        code={code(doc)}
        codeSub={isDraft(doc) ? "Not issued" : SERVICE_LABELS[doc.service]}
      />
      <View style={{ marginTop: 10, marginBottom: 10 }}>
        <Text style={{ fontWeight: 700, marginBottom: 3 }}>{addresseeName(p)},</Text>
        <Text>{ANNEX_GREETING}</Text>
      </View>
      {isDraft(doc) ? (
        <View style={{ borderLeftWidth: 3, borderLeftColor: C.ink, backgroundColor: C.field, padding: 6, marginBottom: 10 }}>
          <Text style={{ fontWeight: 600 }}>{DRAFT_NOTE}</Text>
        </View>
      ) : null}
      <Section title="Customer information" keep>
        <Fields
          items={[
            ["Renter's name (designation)", [to.contactName, to.designation ? `(${to.designation})` : null].filter(Boolean).join(" ")],
            ["Company", to.company],
            ["Email address", to.email],
            ["Contact no.", to.phone ? fmtPhone(to.phone) : null],
          ]}
        />
      </Section>
      <Section title="Booking details" keep>
        <Fields
          items={[
            ["Quotation number", code(doc)],
            ["Quotation issue date", doc.issuedAt ? fmtLongDate(doc.issuedAt) : "Set when issued"],
            ...(trips
              ? ([
                  ["Service", SERVICE_LABELS[doc.service]],
                  ["Number of trips", String(trips.length)],
                ] as [string, string][])
              : ([
                  ["Vehicle category", vehicleCategory(doc)],
                  ["Unit model", doc.vehicleName ?? "To be assigned upon confirmation"],
                ] as [string, string][])),
            ...((trips ? [] : wd && r.service === "with_driver"
              ? [
                  ["Service area", SERVICE_AREA_LABELS[r.inputs.serviceArea]],
                  ["Trip type", `${WD_PACKAGE_LABELS[r.inputs.package]} · ${r.hoursTier}-hour package`],
                  ["Pick-up", f.pickupPlace],
                  ["Drop-off", f.dropoffPlace || f.destination],
                ]
              : [
                  ["Vehicle release", fmtDateTime(doc.startAt)],
                  ["Vehicle return", fmtDateTime(doc.endAt)],
                  ["Duration", durationText(doc)],
                  ["Authorized area of use", [f.areaFrom || "Davao City", f.destination].filter(Boolean).join(" → ")],
                  ["CDW", r.service === "self_drive" && r.inputs.withCdw ? "With CDW" : "Without CDW"],
                ]) as [string, string][]),
          ]}
        />
      </Section>
      {trips ? (
        <Section title="Trips">
          <TripTable rows={tripRows(trips, false)} />
          {trips.map((t) => (wd && t.form.itinerary ? <Field key={t.no} width="100%" style={{ marginTop: 6 }} label={`Trip ${t.no} itinerary`} value={t.form.itinerary} /> : null))}
        </Section>
      ) : wd ? (
        <Section title="Travel schedule">
          <ScheduleWithDriver doc={doc} />
        </Section>
      ) : null}
      <Section title="Rental rates and fees">
        {trips && !wd ? <TripCharges trips={trips} /> : wd ? <ChargeTable rows={trips ? tripDayRows(trips) : wdDayRows(doc)} cols={["Travel date", "Rate", "Amount"]} /> : <ChargeTable rows={lines} cols={["Rate / fee", "Basis", "Amount"]} />}
        <Ladder rows={rates(doc)} width="70%" />
      </Section>
      <Section title="Notes" keep>
        {r.service === "with_driver" ? (
          <Fields
            items={[
              ["Excess hour", trips ? tripExcessHours(trips) : excessHourText(doc, PRICING_BASIS_LABELS[r.inputs.pricingBasis])],
              ["Night differential", NIGHT_DIFF_TEXT],
              ["Parking and toll fees", "Actual cost"],
              ["Incidental charges", "Actual cost"],
            ]}
          />
        ) : (
          <Fields
            items={[
              ["Reservation fee (to confirm)", r.service === "self_drive" ? fmtPeso(r.payable.reservationFee) : null],
              ["Balance on release", r.service === "self_drive" ? fmtPeso(r.payable.balanceOnRelease) : null],
              ["Mileage allowance", "150 km per rental day"],
              ["Deposit refund", "After vehicle inspection on return"],
            ]}
          />
        )}
        {packages.map((k) => (
          <Text key={k} style={[s.note, { marginTop: 2 }]}>{`${PACKAGE_DESCRIPTIONS[k].title}: ${PACKAGE_DESCRIPTIONS[k].text}`}</Text>
        ))}
      </Section>
      <Section title="Remarks">
        <Bullets numbered items={proposalRemarks(doc)} />
      </Section>
      <View wrap={false} style={{ marginTop: 4 }}>
        <Text style={{ fontWeight: 600 }}>{PROPOSAL_THANKS}</Text>
        <Text style={{ fontWeight: 800, marginTop: 4 }}>{PROPOSAL_SIGNOFF}</Text>
        <Strip
          items={[
            ["Valid until", doc.validUntil ? fmtDateTime(doc.validUntil) : "Set when issued"],
            ["Your booking consultant", doc.consultantName],
            ["Reference", code(doc)],
          ]}
        />
      </View>
    </>
  );
}

export function ProposalPdf({ p }: { p: ProposalDoc }) {
  const { doc } = p;
  const b = doc.business;
  const contact = `${b.address} · ${fmtPhone(b.mobile)} · ${fmtPhone(b.landline)} · ${b.email}`;
  const page = (children: React.ReactNode) => (
    <Page size="A4" style={s.page}>
      {isDraft(doc) ? <DraftMark /> : null}
      <DocHead business={b} />
      {children}
      <Footer text={contact} left={`Formal quotation · ${code(doc)}`} />
    </Page>
  );
  return (
    <Document title={`Formal quotation ${code(doc)}`} author={b.name} creator={b.name} producer={b.name}>
      {page(<Letter p={p} />)}
      {page(<Annex p={p} />)}
    </Document>
  );
}

export async function renderProposalPdf(p: ProposalDoc): Promise<Buffer> {
  return renderToBuffer(<ProposalPdf p={p} />);
}
