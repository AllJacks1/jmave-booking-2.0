/**
 * The PDF kit: "Davao Grid" (DESIGN.md) in print. Logo yellow / ink / white,
 * Archivo, square corners, rules instead of shadows, one payable figure on a
 * yellow field. Every client document (client copies, formal quotations,
 * VRA) and the board PDF build from these pieces so they read as one set.
 * Server only.
 */
import "server-only";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Image, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ComponentProps, ReactNode } from "react";
import { fmtPeso, fmtPhone, type Business } from "@/lib/quotes/document";
import { splitBold } from "@/lib/quotes/rich";
import { PDF_FONT, registerPdfFonts } from "./fonts";

registerPdfFonts();

/** DESIGN.md colour tokens converted from OKLCH to sRGB. */
export const C = {
  yellow: "#fccd08",
  ink: "#0f0f0f",
  white: "#ffffff",
  field: "#f0f0ef",
  muted: "#565552",
  hair: "#dad9d7",
  edge: "#878683",
  red: "#b7191c",
  redSoft: "#ffece9",
  green: "#197037",
  greenSoft: "#def8e2",
  amber: "#915200",
  amberSoft: "#fff0cc",
} as const;

/** A4 portrait height in points. */
const A4_HEIGHT = 841.89;

const LOGO = path.join(process.cwd(), "public", "brand", "jmave-logo.png");
let logoData: Buffer | null | undefined;
/**
 * Logo bytes (read once). Passed as data, not a path: react-pdf reads a
 * Windows path like `C:\…` as a URL with scheme `c:` and draws nothing.
 */
function logo(): { data: Buffer; format: "png" } | null {
  if (logoData === undefined) logoData = existsSync(LOGO) ? readFileSync(LOGO) : null;
  return logoData ? { data: logoData, format: "png" } : null;
}

type Style = ComponentProps<typeof View>["style"];

/*
 * react-pdf resolves a unitless lineHeight against the element's OWN
 * fontSize (18pt when it has none), so any style with lineHeight also sets
 * fontSize; everything else inherits the page's resolved line height.
 */
export const s = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT,
    fontSize: 8.5,
    fontWeight: 500,
    color: C.ink,
    paddingTop: 28,
    paddingBottom: 58,
    paddingHorizontal: 34,
    lineHeight: 1.35,
    fontFeatureSettings: ["tnum"],
  },
  // Head: logo left, business lines right, 4px yellow rule under it.
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 8 },
  logo: { width: 150, height: 40 },
  wordmark: { fontSize: 22, fontWeight: 800, textTransform: "uppercase", letterSpacing: -0.2 },
  biz: { alignItems: "flex-end", maxWidth: 270 },
  bizLine: { color: C.muted, fontSize: 7.5, textAlign: "right" },
  headRule: { height: 4, backgroundColor: C.yellow, marginBottom: 10 },
  // Service band: yellow (Self-Drive) or ink (With Driver), condensed-feel heavy caps.
  band: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 8, paddingHorizontal: 12 },
  bandTitle: { fontSize: 15, fontWeight: 800, textTransform: "uppercase", letterSpacing: 0.2, lineHeight: 1.05 },
  bandSub: { fontSize: 7.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.8, marginTop: 2, lineHeight: 1.2 },
  bandCode: { fontSize: 14, fontWeight: 800, letterSpacing: 0.3, textAlign: "right", lineHeight: 1.1 },
  // Check strip on the muted field.
  strip: { flexDirection: "row", flexWrap: "wrap", backgroundColor: C.field, paddingVertical: 7, paddingHorizontal: 12, marginBottom: 12 },
  // Sections: 2px ink rule over a label-caps title.
  section: { borderTopWidth: 2, borderTopColor: C.ink, paddingTop: 5, marginBottom: 11 },
  sectionTitle: { fontSize: 7.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.9, marginBottom: 5 },
  label: { color: C.muted, fontSize: 6.8, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 1 },
  value: { fontSize: 8.8, fontWeight: 600 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  note: { color: C.muted, fontSize: 7.8 },
  // Charge table.
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: C.ink, paddingBottom: 3 },
  thText: { color: C.muted, fontSize: 6.8, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.6 },
  tr: { flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: C.hair, paddingVertical: 3.2, alignItems: "flex-start" },
  less: { fontSize: 6, fontWeight: 700, color: C.red, borderWidth: 0.8, borderColor: C.red, paddingHorizontal: 2, marginRight: 4, letterSpacing: 0.4 },
  // Total ladder (DESIGN.md "The total ladder", scaled for A4 print).
  ladderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingVertical: 3, paddingHorizontal: 8, borderTopWidth: 0.6, borderTopColor: C.hair },
  minor: { fontSize: 8.5, color: C.muted },
  payment: { fontSize: 10.5, fontWeight: 700 },
  major: { fontSize: 13, fontWeight: 700 },
  payableRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: C.yellow, paddingVertical: 8, paddingHorizontal: 10, marginTop: 4 },
  payableLabel: { fontSize: 10.5, fontWeight: 700 },
  payableFigure: { fontSize: 20, fontWeight: 800, letterSpacing: -0.3, lineHeight: 1 },
  bulletRow: { flexDirection: "row", marginBottom: 2 },
  bullet: { width: 9 },
  footer: { position: "absolute", left: 34, right: 34, bottom: 22, borderTopWidth: 0.6, borderTopColor: C.hair, paddingTop: 5, color: C.muted, fontSize: 6.6 },
  chip: { alignSelf: "flex-start", fontSize: 7.5, fontWeight: 700, paddingVertical: 2, paddingHorizontal: 6, textTransform: "uppercase", letterSpacing: 0.5 },
  sigLine: { borderBottomWidth: 0.8, borderBottomColor: C.ink, height: 22 },
});

/** `₱1,580.00`; negative keeps the hyphen in exports (DESIGN.md 2026-12-01). */
export const peso = fmtPeso;

// ---------------------------------------------------------------------------
// Head, band, strip, footer
// ---------------------------------------------------------------------------

export function DocHead({ business }: { business: Business }) {
  return (
    <View>
      <View style={s.head}>
        {logo() ? (
          // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt
          <Image src={logo()!} style={s.logo} />
        ) : (
          <Text style={s.wordmark}>{business.name}</Text>
        )}
        <View style={s.biz}>
          <Text style={[s.bizLine, { color: C.ink, fontWeight: 700 }]}>{business.legalName || business.name}</Text>
          <Text style={s.bizLine}>{business.address}</Text>
          <Text style={s.bizLine}>
            {fmtPhone(business.mobile)} · {fmtPhone(business.landline)} · {business.email}
          </Text>
        </View>
      </View>
      <View style={s.headRule} />
    </View>
  );
}

/** The logo alone at a given size (wordmark text when the file is missing). */
export function Logo({ business, width, height }: { business: Business; width: number; height: number }) {
  const src = logo();
  return src ? (
    // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt
    <Image src={src} style={{ width, height, objectFit: "contain" }} />
  ) : (
    <Text style={{ fontSize: height * 0.45, fontWeight: 800, textTransform: "uppercase" }}>{business.name}</Text>
  );
}

export type Tone = "yellow" | "ink";

/** Service band. Self-Drive is yellow, With Driver is ink (The Service Pair Rule). */
export function Band({ tone, title, sub, code, codeSub }: { tone: Tone; title: string; sub?: string; code?: string | null; codeSub?: string }) {
  const fg = tone === "yellow" ? C.ink : C.white;
  return (
    <View style={[s.band, { backgroundColor: tone === "yellow" ? C.yellow : C.ink }]} wrap={false}>
      <View style={{ maxWidth: "65%" }}>
        <Text style={[s.bandTitle, { color: fg }]}>{title}</Text>
        {sub ? <Text style={[s.bandSub, { color: fg }]}>{sub}</Text> : null}
      </View>
      {code ? (
        <View>
          <Text style={[s.bandCode, { color: fg }]}>{code}</Text>
          {codeSub ? <Text style={[s.bandSub, { color: fg, textAlign: "right" }]}>{codeSub}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/** Label/value pairs on the muted field, under the band. */
export function Strip({ items }: { items: [string, ReactNode][] }) {
  const w = `${100 / Math.max(1, items.length)}%`;
  return (
    <View style={s.strip} wrap={false}>
      {items.map(([k, v]) => (
        <View key={k} style={{ width: w, paddingRight: 6 }}>
          <Text style={s.label}>{k}</Text>
          {typeof v === "string" || v === null || v === undefined ? <Text style={s.value}>{blank(v)}</Text> : v}
        </View>
      ))}
    </View>
  );
}

/** Fixed footer on every page: the document's fine print + page count. */
export function Footer({ text, left }: { text?: string; left?: string }) {
  return (
    // The page counter is its own fixed text, anchored from the top: react-pdf
    // re-resolves the inherited unitless lineHeight on `render` texts (making
    // the box very tall), so a bottom-anchored counter lands off the page,
    // and a `render` text nested in another view drops the whole footer.
    <>
      <View style={s.footer} fixed>
        {text ? <Text style={{ textAlign: "center", marginBottom: 2 }}>{text}</Text> : null}
        <Text style={{ paddingRight: 70 }}>{left ?? " "}</Text>
      </View>
      <Text
        fixed
        style={{ position: "absolute", right: 34, top: A4_HEIGHT - 30, fontSize: 6.6, color: C.muted }}
        render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
      />
    </>
  );
}

/** Faint diagonal "DRAFT" over every page of an unissued document. */
export function DraftMark() {
  return (
    <View fixed style={{ position: "absolute", top: 330, left: 60, right: 60, alignItems: "center", transform: "rotate(-30deg)" }}>
      <Text style={{ fontSize: 110, fontWeight: 800, color: C.ink, opacity: 0.06, letterSpacing: 8 }}>DRAFT</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Sections and fields
// ---------------------------------------------------------------------------

export function blank(v: ReactNode): ReactNode {
  return v === null || v === undefined || v === "" ? "—" : v;
}

/** `keep`: never split this section across pages (short blocks). */
export function Section({ title, right, children, keep = false, style }: { title: string; right?: string; children: ReactNode; keep?: boolean; style?: Style }) {
  return (
    <View style={[s.section, style ?? {}]} wrap={!keep}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }} minPresenceAhead={40}>
        <Text style={s.sectionTitle}>{title}</Text>
        {right ? <Text style={[s.sectionTitle, { color: C.muted }]}>{right}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export function Field({ label, value, width = "50%", style }: { label: string; value: ReactNode; width?: string; style?: Style }) {
  return (
    <View style={[{ width, paddingRight: 8, marginBottom: 5 }, style ?? {}]} wrap={false}>
      <Text style={s.label}>{label}</Text>
      <Text style={s.value}>{blank(value)}</Text>
    </View>
  );
}

/** Fields in `cols` equal columns. */
export function Fields({ items, cols = 2 }: { items: [string, ReactNode][]; cols?: number }) {
  const width = `${100 / cols}%`;
  return (
    <View style={s.grid}>
      {items.map(([k, v]) => (
        <Field key={k} label={k} value={v} width={width} />
      ))}
    </View>
  );
}

/** Two sections side by side (e.g. Client details | Driver details). */
export function Pair({ children, keep = false }: { children: [ReactNode, ReactNode]; keep?: boolean }) {
  return (
    <View style={{ flexDirection: "row", gap: 14 }} wrap={!keep}>
      <View style={{ flex: 1 }}>{children[0]}</View>
      <View style={{ flex: 1 }}>{children[1]}</View>
    </View>
  );
}

export type ChipTone = "pending" | "confirmed" | "draft" | "ink";

/** Status chip: the word always carries the meaning; never yellow. */
export function Chip({ tone, children }: { tone: ChipTone; children: string }) {
  const look =
    tone === "confirmed"
      ? { backgroundColor: C.greenSoft, color: C.green }
      : tone === "pending"
        ? { backgroundColor: C.amberSoft, color: C.amber }
        : tone === "ink"
          ? { backgroundColor: C.ink, color: C.white }
          : { borderWidth: 0.8, borderStyle: "dashed" as const, borderColor: C.edge, color: C.ink };
  return <Text style={[s.chip, look]}>{children}</Text>;
}

/** Text with some phrases set bold (the old client copies bold key terms). */
export function Rich({ text, bold = [], style }: { text: string; bold?: readonly string[]; style?: Style }) {
  const parts = splitBold(text, bold);
  return (
    <Text style={style}>
      {parts.map((p, i) =>
        p.bold ? (
          <Text key={i} style={{ fontWeight: 700 }}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Text>
  );
}

export function Bullets({ items, bold = [], numbered = false }: { items: string[]; bold?: readonly string[]; numbered?: boolean }) {
  return (
    <View>
      {items.map((t, i) => (
        <View key={`${i}-${t.slice(0, 20)}`} style={s.bulletRow} wrap={false}>
          <Text style={[s.bullet, numbered ? { width: 13, fontWeight: 700 } : {}]}>{numbered ? `${i + 1}.` : "•"}</Text>
          <Rich text={t} bold={bold} style={{ flex: 1 }} />
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

export type ChargeRow = {
  label: string;
  remark?: string;
  amount: number | null;
  /** Reducing line: LESS tag, red figure. */
  less?: boolean;
  /** Row kept from the fixed breakdown but not charged on this quotation. */
  muted?: boolean;
};

/** Charge lines: item, remarks, one right-aligned amount column. */
export function ChargeTable({ rows, cols = ["Item", "Remarks", "Amount"] }: { rows: ChargeRow[]; cols?: [string, string, string] }) {
  return (
    <View>
      <View style={s.th} fixed>
        <Text style={[s.thText, { width: "40%" }]}>{cols[0]}</Text>
        <Text style={[s.thText, { width: "38%" }]}>{cols[1]}</Text>
        <Text style={[s.thText, { width: "22%", textAlign: "right" }]}>{cols[2]}</Text>
      </View>
      {rows.map((r, i) => (
        <View key={`${r.label}-${i}`} style={[s.tr, r.less ? { backgroundColor: C.redSoft } : {}]} wrap={false}>
          <View style={{ width: "40%", flexDirection: "row", alignItems: "flex-start", paddingRight: 6 }}>
            {r.less ? <Text style={s.less}>LESS</Text> : null}
            <Text style={[{ flex: 1, fontWeight: 600 }, r.muted ? { color: C.muted, fontWeight: 500 } : {}]}>{r.label}</Text>
          </View>
          <Text style={{ width: "38%", paddingRight: 6, color: C.muted, fontSize: 7.6 }}>{r.remark ?? ""}</Text>
          <Text style={[{ width: "22%", textAlign: "right", fontWeight: 600 }, r.less ? { color: C.red } : {}, r.muted ? { color: C.muted, fontWeight: 500 } : {}]}>
            {r.amount === null ? "—" : peso(r.amount)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Trips of a combined quotation, one row each; the last column holds the trip's price when given. */
export function TripTable({ rows }: { rows: { trip: string; schedule: string; vehicle: string; route: string; amount?: number }[] }) {
  const W = rows.some((r) => r.amount !== undefined) ? ["8%", "28%", "23%", "25%", "16%"] : ["8%", "32%", "28%", "32%", "0%"];
  const head = ["Trip", "Schedule", "Vehicle", "Route", ...(W[4] === "0%" ? [] : ["Amount"])];
  return (
    <View>
      <View style={s.th} fixed>
        {head.map((h, i) => (
          <Text key={h} style={[s.thText, { width: W[i] }, i === 4 ? { textAlign: "right" } : {}]}>
            {h}
          </Text>
        ))}
      </View>
      {rows.map((r) => (
        <View key={r.trip} style={s.tr} wrap={false}>
          <Text style={{ width: W[0], fontWeight: 700 }}>{r.trip}</Text>
          <Text style={{ width: W[1], paddingRight: 6 }}>{r.schedule}</Text>
          <Text style={{ width: W[2], paddingRight: 6 }}>{r.vehicle}</Text>
          <Text style={{ width: W[3], paddingRight: 6 }}>{r.route}</Text>
          {r.amount !== undefined ? <Text style={{ width: W[4], textAlign: "right", fontWeight: 600 }}>{peso(r.amount)}</Text> : null}
        </View>
      ))}
    </View>
  );
}

export type Tier = "minor" | "payment" | "major" | "payable";
export type LadderRow = { label: string; amount: number; tier: Tier; note?: string };

/**
 * The total ladder: size tiers, a 2px ink rule above the major tier, the one
 * payable figure on the yellow field (The One Payable Rule).
 */
export function Ladder({ rows, width = "62%" }: { rows: LadderRow[]; width?: string }) {
  return (
    <View style={{ marginLeft: "auto", width, marginTop: 4 }} wrap={false}>
      {rows.map((r) =>
        r.tier === "payable" ? (
          <View key={r.label} style={s.payableRow}>
            {/* Shrinks so a long note (amount in words) wraps instead of running under the figure. */}
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={s.payableLabel}>{r.label}</Text>
              {r.note ? <Text style={{ fontSize: 6.8, fontWeight: 600, marginTop: 1 }}>{r.note}</Text> : null}
            </View>
            <Text style={s.payableFigure}>{peso(r.amount)}</Text>
          </View>
        ) : (
          <View key={r.label} style={[s.ladderRow, r.tier === "major" ? { borderTopWidth: 2, borderTopColor: C.ink } : {}]}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={s[r.tier]}>{r.label}</Text>
              {r.note ? <Text style={[s.note, { fontSize: 6.8 }]}>{r.note}</Text> : null}
            </View>
            <Text style={[s[r.tier], r.amount < 0 ? { color: C.red } : {}]}>{peso(r.amount)}</Text>
          </View>
        ),
      )}
    </View>
  );
}

/** A signature line with its caption under it. */
export function Signature({ caption, name, width = "100%" }: { caption: string; name?: string | null; width?: string }) {
  return (
    <View style={{ width }} wrap={false}>
      <View style={[s.sigLine, { justifyContent: "flex-end" }]}>{name ? <Text style={{ fontWeight: 700, textAlign: "center", marginBottom: 2 }}>{name}</Text> : null}</View>
      <Text style={[s.label, { textAlign: "center", marginTop: 2 }]}>{caption}</Text>
    </View>
  );
}
