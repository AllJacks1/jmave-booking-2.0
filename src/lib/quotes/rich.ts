/** Bold phrases inside fixed client text (PDF and share page). */

/** Split `text` around the first occurrence of each phrase. Pure. */
export function splitBold(text: string, phrases: readonly string[]): { text: string; bold: boolean }[] {
  const hits = phrases
    .map((p) => ({ p, at: p ? text.indexOf(p) : -1 }))
    .filter((h) => h.at >= 0)
    .sort((a, b) => a.at - b.at);
  const out: { text: string; bold: boolean }[] = [];
  let pos = 0;
  for (const h of hits) {
    if (h.at < pos) continue;
    if (h.at > pos) out.push({ text: text.slice(pos, h.at), bold: false });
    out.push({ text: h.p, bold: true });
    pos = h.at + h.p.length;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), bold: false });
  return out;
}
