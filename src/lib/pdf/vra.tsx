/**
 * Vehicle Rental Agreement PDF (US Legal portrait, one page). A copy of the
 * paper VRA staff use today (the "Self-Driven and With Driver" Google Sheets
 * form): plain black lines, small logo, same rows, labels and order. Amounts
 * the booking already holds are printed; everything else stays a blank line
 * to fill in by hand. Payment cells are filled only on the totals rows
 * (Refundable Deposit, Total Turnover Collection, Receiving Collection).
 * Kept beyond the paper: the acknowledgement and four signature lines.
 * Server only.
 */
import "server-only";
import { Document, Page, renderToBuffer, Text, View } from "@react-pdf/renderer";
import type { ComponentProps, ReactNode } from "react";
import { fuelText } from "@/lib/check-in/format";
import { fmtAmount, fmtDate, fmtLongDate, fmtPhone, fmtTime } from "@/lib/quotes/document";
import { sumColumns, VRA_COLUMN_LABELS, VRA_COLUMNS, type ColumnSplit, type VraDoc, type VraRow } from "@/lib/vra/document";
import { Logo, Signature } from "./brand";
import { PDF_FONT } from "./fonts";

export const VRA_TITLE = "Vehicle Rental Agreement";
export const VRA_ACKNOWLEDGEMENT =
  "By signing, the client confirms receipt (on release) or turnover (on return) of the vehicle in the condition, fuel level and odometer reading recorded above, and agrees to the charges stated in this Vehicle Rental Agreement.";

type Style = ComponentProps<typeof View>["style"];

const INK = "#111111";
const MUTED = "#555555";

/** Column widths in points (Legal 612 pt wide, 24 pt margins → 564). */
const W = { label: 108, amount: 72, method: 40, gap: 6, retAmount: 62, retMethod: 39.5 } as const;
const LEFT = W.label + W.amount + W.method * 4; // 340
const RIGHT = W.retAmount + W.retMethod * 4; // 220

const base = { fontFamily: PDF_FONT, fontSize: 7.6, fontWeight: 400, color: INK, lineHeight: 1.25 } as const;

function amt(v: number | null | undefined): string | null {
  return v === null || v === undefined ? null : fmtAmount(v);
}

/** A ruled cell: the value sits on a thin black line, or the line is blank. */
function Cell({ value, width, align = "left", bold = false, style }: { value?: ReactNode; width: number; align?: "left" | "center" | "right"; bold?: boolean; style?: Style }) {
  return (
    <View style={[{ width, paddingHorizontal: 2 }, style]}>
      <View style={{ borderBottomWidth: 0.5, borderBottomColor: INK, minHeight: 11, justifyContent: "flex-end" }}>
        {value !== null && value !== undefined && value !== "" ? <Text style={{ textAlign: align, fontWeight: bold ? 700 : 400 }}>{value}</Text> : null}
      </View>
    </View>
  );
}

function Dotted() {
  return <View style={{ borderBottomWidth: 0.8, borderBottomColor: INK, borderBottomStyle: "dotted", marginVertical: 5 }} />;
}

function Circle({ on }: { on: boolean }) {
  return <View style={{ width: 7, height: 7, borderRadius: 3.5, borderWidth: 0.6, borderColor: INK, backgroundColor: on ? INK : undefined, marginRight: 3 }} />;
}

// ---------------------------------------------------------------------------
// Head and client / vehicle block
// ---------------------------------------------------------------------------

function Head({ doc }: { doc: VraDoc }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
      <Logo business={doc.business} width={120} height={30} />
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ borderWidth: 0.6, borderColor: INK, borderRadius: 3, paddingVertical: 3, paddingHorizontal: 6, marginRight: 8 }}>
          <Text style={{ fontSize: 8.5 }}>{VRA_TITLE} No</Text>
        </View>
        <Text style={{ fontSize: 12, fontWeight: 700 }}>: </Text>
        <Text style={{ fontSize: 12, fontWeight: 700, textDecoration: "underline" }}>{doc.number}</Text>
      </View>
    </View>
  );
}

function Pair({ label, value, labelW, valueW }: { label: string; value: ReactNode; labelW: number; valueW: number }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
      <Text style={{ width: labelW }}>{label}</Text>
      <Cell value={value} width={valueW} />
    </View>
  );
}

function InfoBlock({ doc }: { doc: VraDoc }) {
  const b = doc.booking;
  const cl = doc.client;
  const wd = b.service === "with_driver";
  const km = (v: number | null) => (v === null ? null : `${v.toLocaleString("en-PH")} km`);
  const vehicle = [doc.vehicle.name ?? doc.vehicle.bodyLabel, doc.vehicle.plate].filter(Boolean).join(" - ") || null;
  const extra = wd
    ? ["Driver", [b.driverName, b.driverPhone ? fmtPhone(b.driverPhone) : null].filter(Boolean).join(" · ") || null]
    : ["License", [b.driverNameOnLicense, b.driversLicenseNo].filter(Boolean).join(" · ") || null];
  const left: ReactNode[] = [
    <Pair key="c" label="Client" labelW={62} valueW={246} value={cl.company ? `${cl.name ?? "—"} (${cl.company})` : cl.name} />,
    <Pair key="p" label="Contact No." labelW={62} valueW={246} value={cl.phone ? fmtPhone(cl.phone) : null} />,
    <Pair key="e" label="Email Address" labelW={62} valueW={246} value={cl.email} />,
    <View key="b" style={{ flexDirection: "row" }}>
      <Pair label="Birthday" labelW={62} valueW={110} value={cl.birthday} />
      <Pair label="Source" labelW={32} valueW={104} value={b.sourceLabel} />
    </View>,
    <Pair key="a" label="Complete Add" labelW={62} valueW={246} value={cl.address} />,
    <Pair key="x" label={extra[0] as string} labelW={62} valueW={246} value={extra[1]} />,
    <Pair key="alt" label="Alternative Person" labelW={76} valueW={232} value={cl.altName} />,
    <Pair key="ap" label="Contact No." labelW={62} valueW={246} value={cl.altPhone ? fmtPhone(cl.altPhone) : null} />,
    <Pair key="d" label="Destination" labelW={62} valueW={246} value={b.destination} />,
  ];
  const r = doc.release;
  const i = doc.return;
  const two = (k: string, l1: string, v1: ReactNode, l2: string, v2: ReactNode) => (
    <View key={k} style={{ flexDirection: "row" }}>
      <Pair label={l1} labelW={46} valueW={80} value={v1} />
      <Pair label={l2} labelW={50} valueW={74} value={v2} />
    </View>
  );
  const right: ReactNode[] = [
    two("v", "Vehicle", vehicle, "Quotation No:", b.number),
    two("d", "Date Out", r.at ? fmtLongDate(r.at) : null, "Date In", i.at ? fmtLongDate(i.at) : null),
    two("t", "Time Out", r.at ? fmtTime(r.at) : null, "Time In", i.at ? fmtTime(i.at) : null),
    two("f", "Fuel Out", r.fuelEighths !== null ? fuelText(r.fuelEighths) : null, "Fuel In", i.fuelEighths !== null ? fuelText(i.fuelEighths) : null),
    two("o", "ODO Out", km(r.odometerKm), "ODO In", km(i.odometerKm)),
    two("k", "Allw. KM", wd ? "N/A" : km(doc.mileage.allowanceKm), "Actual KM", km(doc.mileage.actualKm)),
    two("r", "Rental Rate", amt(doc.rentalRate), "Excess KM", km(doc.mileage.excessKm)),
    two("i", "Inspector Out", r.inspector, "Inspector In", i.inspector),
    <View key="ct" style={{ flexDirection: "row", alignItems: "center", height: 13 }}>
      <Text style={{ width: 46 }}>Client Type:</Text>
      <Circle on={cl.type === "individual"} />
      <Text style={{ width: 77 }}>Individual</Text>
      <Circle on={cl.type === "corporate"} />
      <Text>Corporate</Text>
    </View>,
  ];
  return (
    <View>
      {left.map((l, k) => (
        <View key={k} style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 2.5 }}>
          <View style={{ width: 310 }}>{l}</View>
          <View style={{ width: 254 }}>{right[k]}</View>
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Releasing / returning grid
// ---------------------------------------------------------------------------

/** Four payment cells; values only when a split is given. */
function Methods({ split, width }: { split?: ColumnSplit; width: number }) {
  return (
    <>
      {VRA_COLUMNS.map((c) => (
        <Cell key={c} width={width} align="right" value={split && split[c] ? fmtAmount(split[c]) : null} style={{ fontSize: 6.8 }} />
      ))}
    </>
  );
}

/** The returning side has a box round it on paper. */
function RightBox({ children, first = false, last = false }: { children: ReactNode; first?: boolean; last?: boolean }) {
  return (
    <View
      style={{
        width: RIGHT,
        flexDirection: "row",
        alignItems: "flex-end",
        borderLeftWidth: 0.6,
        borderRightWidth: 0.6,
        borderTopWidth: first ? 0.6 : 0,
        borderBottomWidth: last ? 0.6 : 0,
        borderColor: INK,
        paddingVertical: 2,
        minHeight: 17,
      }}
    >
      {children}
    </View>
  );
}

function GridRow({ left, right, first, last }: { left: ReactNode; right: ReactNode; first?: boolean; last?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "stretch" }} wrap={false}>
      <View style={{ width: LEFT, flexDirection: "row", alignItems: "flex-end", paddingVertical: 2, minHeight: 17 }}>{left}</View>
      <RightBox first={first} last={last}>
        {right}
      </RightBox>
    </View>
  );
}

function MoneyRow({ row }: { row: VraRow }) {
  return (
    <GridRow
      left={
        <>
          <Text style={{ width: W.label }}>{row.label}</Text>
          <Cell width={W.amount} value={amt(row.releasing)} />
          <Methods width={W.method} />
        </>
      }
      right={
        <>
          <Cell width={W.retAmount} value={amt(row.returning)} />
          <Methods width={W.retMethod} />
        </>
      }
    />
  );
}

function Coverage({ label, c }: { label: string; c: VraDoc["coverage"]["rental"] }) {
  const date = (d: Date, withTime: boolean) => (withTime ? `${fmtDate(d)} ${fmtTime(d)}` : fmtLongDate(d));
  const withTime = label !== "Rental Coverage";
  return (
    <GridRow
      left={
        <>
          <Text style={{ width: W.label, paddingLeft: 26, fontStyle: "italic", fontSize: 7 }}>*{label}</Text>
          <Cell width={110} align="center" value={c.releasing ? date(c.releasing.from, withTime) : null} />
          <Text style={{ width: 12, textAlign: "center" }}>to</Text>
          <Cell width={110} align="center" value={c.releasing ? date(c.releasing.to, withTime) : null} />
        </>
      }
      right={
        <>
          <Text style={{ width: 80, fontStyle: "italic", fontSize: 7, paddingLeft: 3 }}>*{label.replace(/ \d$/, "")}</Text>
          <Cell width={64} align="center" value={c.returning ? date(c.returning.from, withTime) : null} style={{ fontSize: 6.2 }} />
          <Text style={{ width: 10, textAlign: "center" }}>to</Text>
          <Cell width={64} align="center" value={c.returning ? date(c.returning.to, withTime) : null} style={{ fontSize: 6.2 }} />
        </>
      }
    />
  );
}

function Grid({ doc }: { doc: VraDoc }) {
  const rw = doc.rows;
  const t = doc.totals;
  const head = (w: number) => VRA_COLUMNS.map((c) => <Text key={c} style={{ width: w, textAlign: "center", color: MUTED }}>{VRA_COLUMN_LABELS[c]}</Text>);
  return (
    <View>
      <GridRow
        first
        left={
          <>
            <Text style={{ width: W.label }} />
            <Text style={{ width: W.amount, fontWeight: 700, paddingLeft: 2 }}>Releasing</Text>
            {head(W.method)}
          </>
        }
        right={
          <>
            <Text style={{ width: W.retAmount, fontWeight: 700, paddingLeft: 3 }}>Returning</Text>
            {head(W.retMethod)}
          </>
        }
      />
      <MoneyRow row={rw.reservation} />
      <Coverage label="Rental Coverage" c={doc.coverage.rental} />
      <MoneyRow row={rw.rental} />
      <MoneyRow row={rw.discount} />
      <MoneyRow row={rw.cdw} />
      <Coverage label="Extension Coverage 1" c={doc.coverage.ext1} />
      <MoneyRow row={rw.rentalExt1} />
      <MoneyRow row={rw.cdwExt1} />
      <Coverage label="Extension Coverage 2" c={doc.coverage.ext2} />
      <MoneyRow row={rw.rentalExt2} />
      <MoneyRow row={rw.cdwExt2} />
      <MoneyRow row={rw.carwash} />
      <MoneyRow row={rw.delivery} />
      <MoneyRow row={rw.beyond} />
      <MoneyRow row={rw.pickup} />
      <MoneyRow row={rw.other} />
      <GridRow
        left={
          <>
            <Text style={{ width: W.label, fontSize: 6.8 }}>TOTAL TURNOVER COLLECTION</Text>
            <Cell width={W.amount - 8} value={fmtAmount(t.turnover)} />
            <Text style={{ width: 8 }}>=</Text>
            <Methods width={W.method} split={sumColumns(doc.collections.reservation, doc.collections.releasing)} />
          </>
        }
        right={
          <>
            <Cell width={W.retAmount} value={t.turnoverReturning ? fmtAmount(t.turnoverReturning) : null} />
            <Methods width={W.retMethod} />
          </>
        }
      />
      <GridRow
        left={
          <>
            <Text style={{ width: W.label, textAlign: "center" }}>(TOC-RF ) + (DEPOSIT)</Text>
            <Cell width={W.amount - 8} bold value={fmtAmount(t.cashOnRelease)} />
            <Text style={{ width: 8 }}>=</Text>
            <Cell width={W.method + 16} value={fmtAmount(t.turnover - t.reservationPaid)} />
            <Text style={{ width: 8, textAlign: "center" }}>+</Text>
            <Cell width={W.method + 16} value={fmtAmount(t.deposit)} />
          </>
        }
        right={<Text />}
      />
      <GridRow
        left={
          <>
            <Text style={{ width: W.label, textAlign: "center", fontWeight: 700 }}>CASH RECEIVED</Text>
            <Cell width={W.amount + W.method * 3 - 20} />
            <Text style={{ width: W.method + 20, fontStyle: "italic", textAlign: "center" }}>(Sign)</Text>
          </>
        }
        right={<Text style={{ fontWeight: 700, fontStyle: "italic", paddingLeft: 3 }}>Additional Charges:</Text>}
      />
      {doc.additional.map((a, k) => (
        <GridRow
          key={a.label}
          left={
            <>
              <Text style={{ width: 78 }}>{a.label}</Text>
              <Text style={{ width: 58, fontStyle: "italic", fontSize: 6.4 }}>*{a.qtyLabel}</Text>
              <Cell width={58} align="center" value={a.qty} />
              <Text style={{ width: 10, textAlign: "center" }}>x</Text>
              <Text style={{ width: 46, fontStyle: "italic", fontSize: 6.4, textAlign: "right", paddingRight: 2 }}>*{a.rateLabel}</Text>
              <Cell width={56} align="center" value={amt(a.rate)} />
              <Text style={{ width: 34, textAlign: "center" }}>=</Text>
            </>
          }
          right={
            <>
              <Cell width={W.retAmount} value={amt(a.amount)} />
              <Methods width={W.retMethod} />
            </>
          }
          last={k === doc.additional.length - 1}
        />
      ))}
      <View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: 3 }} wrap={false}>
        <Text style={{ width: LEFT - 70, textAlign: "right", fontWeight: 700, fontSize: 7 }}>RECEIVING COLLECTION</Text>
        <Cell width={58} value={fmtAmount(t.receiving)} />
        <Text style={{ width: 12, textAlign: "center" }}>=</Text>
        <View style={{ width: W.gap }} />
        <View style={{ width: W.retAmount }} />
        <Methods width={W.retMethod} split={doc.collections.returning} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-end", marginTop: 3 }} wrap={false}>
        <Text style={{ width: LEFT - 70, textAlign: "right", fontWeight: 700, fontSize: 7 }}>CASH RECEIVED (UPON RETURN)</Text>
        <Cell width={58} />
        <Text style={{ width: 12, textAlign: "center" }}>+</Text>
        <View style={{ width: W.gap }} />
        <Cell width={W.retAmount} />
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Equation, other expenses, notes, finance block
// ---------------------------------------------------------------------------

/** Worked out on return; blank lines until the car is back (as on the paper). */
function Equation({ doc }: { doc: VraDoc }) {
  const o = doc.overview;
  const done = doc.return.at !== null;
  const items: [string, number][] = [
    ["Total Due", o.totalDue],
    ["Releasing Amount", o.releasingAmount],
    ["Returning Amount", o.returningAmount],
    ["Deposit", o.deposit],
    ["Remaining Bal.", Math.abs(o.remainingBalance)],
  ];
  const ops = ["-", "=", "-", "="];
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end" }} wrap={false}>
      {items.map(([label, value], k) => (
        <View key={label} style={{ flexDirection: "row", alignItems: "flex-end" }}>
          <View style={{ width: 82 }}>
            <Cell width={82} align="center" value={done ? fmtAmount(value) : null} />
            <Text style={{ textAlign: "center", marginTop: 2 }}>{label}</Text>
          </View>
          {k < ops.length ? <Text style={{ width: 22, textAlign: "center", marginBottom: 12 }}>{ops[k]}</Text> : null}
        </View>
      ))}
      <View style={{ marginLeft: 18, marginBottom: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 3 }}>
          <Circle on={done && o.remainingBalance < 0} />
          <Text style={{ fontStyle: "italic" }}>Return</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Circle on={done && o.remainingBalance > 0} />
          <Text style={{ fontStyle: "italic" }}>Collect</Text>
        </View>
      </View>
    </View>
  );
}

function Notes({ doc }: { doc: VraDoc }) {
  const other = doc.otherExpenses.map((e) => `${e.label} ${fmtAmount(e.amount)}`).join("; ");
  const notes = [doc.release.notes ? `Release: ${doc.release.notes}` : null, doc.return.notes ? `Return: ${doc.return.notes}` : null].filter(Boolean).join("  ·  ");
  return (
    <View style={{ marginTop: 8 }} wrap={false}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", marginBottom: 6 }}>
        <Text style={{ width: 92, paddingLeft: 26, fontStyle: "italic", fontSize: 7 }}>*Other Expenses:</Text>
        <Cell width={472} value={other || null} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "stretch" }}>
        <Text style={{ width: 40, fontWeight: 700, alignSelf: "center" }}>Notes</Text>
        <View style={{ flex: 1, borderWidth: 0.6, borderStyle: "dashed", borderColor: INK, minHeight: 22, padding: 4 }}>
          <Text>{notes}</Text>
        </View>
      </View>
    </View>
  );
}

function Finance() {
  const dots = (w: number) => <View style={{ width: w, borderBottomWidth: 0.6, borderBottomColor: INK, borderBottomStyle: "dotted", height: 10 }} />;
  const pairs: [string, string][] = [
    ["SI No.", "SRS No."],
    ["SRS Amount", "Cash Amount"],
    ["Officer", "Date Recorded"],
  ];
  const half = (k: string) => (
    <View key={k} style={{ width: 278 }}>
      {pairs.map(([a, b]) => (
        <View key={a} style={{ flexDirection: "row", alignItems: "flex-end", marginBottom: 2 }}>
          <Text style={{ width: 56, fontSize: 7 }}>{a}</Text>
          {dots(80)}
          <Text style={{ width: 62, fontSize: 7, paddingLeft: 6 }}>{b}</Text>
          {dots(80)}
        </View>
      ))}
    </View>
  );
  return (
    <View style={{ marginTop: 8, borderTopWidth: 0.8, borderTopColor: INK, paddingTop: 4 }} wrap={false}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <Text style={{ fontWeight: 700, fontStyle: "italic" }}>For Finance and Sales</Text>
        <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
          <View style={{ width: 8, height: 8, borderWidth: 0.6, borderColor: INK, marginRight: 4 }} />
          <Text style={{ marginRight: 4 }}>Masterlist LN:</Text>
          <View style={{ width: 60, borderBottomWidth: 0.6, borderBottomColor: INK, borderBottomStyle: "dashed", height: 9 }} />
        </View>
      </View>
      {[0, 1].map((g) => (
        <View key={g} style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 3 }}>
          {half(`a${g}`)}
          {half(`b${g}`)}
        </View>
      ))}
    </View>
  );
}

function Signatures({ doc }: { doc: VraDoc }) {
  return (
    <View wrap={false} style={{ marginTop: 10 }}>
      <Text style={{ color: MUTED, fontSize: 7, marginBottom: 10 }}>{VRA_ACKNOWLEDGEMENT}</Text>
      <View style={{ flexDirection: "row", gap: 16 }}>
        <Signature width="25%" caption="Released by (inspector)" name={doc.release.inspector} />
        <Signature width="25%" caption="Client — on release" name={doc.client.name} />
        <Signature width="25%" caption="Received by (inspector)" name={doc.return.inspector} />
        <Signature width="25%" caption="Client — on return" />
      </View>
    </View>
  );
}

export function VraPdf({ doc }: { doc: VraDoc }) {
  const b = doc.business;
  return (
    <Document title={`${VRA_TITLE} ${doc.number} ${doc.booking.number}`} author={b.name} creator={b.name} producer={b.name}>
      <Page size="LEGAL" style={[base, { paddingTop: 24, paddingBottom: 30, paddingHorizontal: 24 }]}>
        <Head doc={doc} />
        <InfoBlock doc={doc} />
        <Dotted />
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 4 }}>
          <Text style={{ fontWeight: 700 }}>SUMMARY OF FEES AND CHARGES:</Text>
          <Text>
            Number of Days : <Text style={{ fontWeight: 700, textDecoration: "underline" }}>{doc.billedDays}</Text>
          </Text>
        </View>
        <View style={{ flexDirection: "row", marginLeft: W.label + W.amount }}>
          {VRA_COLUMNS.map((c) => (
            <Text key={c} style={{ width: W.method, textAlign: "center", fontWeight: 700 }}>
              {VRA_COLUMN_LABELS[c]}
            </Text>
          ))}
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
          <Text style={{ width: W.label, fontWeight: 700 }}>Refundable Deposit:</Text>
          <Cell width={W.amount} align="center" value={fmtAmount(doc.totals.deposit)} />
          <Methods width={W.method} split={doc.collections.deposit} />
          <Text style={{ marginLeft: W.gap + 6, fontStyle: "italic" }}>(released upon return of car)</Text>
        </View>
        <Dotted />
        <Grid doc={doc} />
        <Dotted />
        <Equation doc={doc} />
        <Notes doc={doc} />
        <Finance />
        <Signatures doc={doc} />
        <Text style={{ position: "absolute", bottom: 14, left: 24, right: 24, textAlign: "center", color: MUTED, fontSize: 6.5 }} fixed>
          {`${VRA_TITLE} ${doc.number} · ${doc.booking.number} · ${b.name}`}
        </Text>
      </Page>
    </Document>
  );
}

export async function renderVraPdf(doc: VraDoc): Promise<Buffer> {
  return renderToBuffer(<VraPdf doc={doc} />);
}
