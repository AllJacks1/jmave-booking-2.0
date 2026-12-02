/**
 * The VRA email. Pure: builds subject, text and HTML; the worker attaches
 * the VRA PDF when it sends.
 */
import { fmtDateTime } from "@/lib/quotes/document";
import type { VraDoc } from "@/lib/vra/document";
import { escapeHtml } from "./quotation-email";

export function vraEmailContent(doc: Pick<VraDoc, "number" | "booking" | "client" | "vehicle" | "business" | "release" | "return">, opts: { message: string; senderName: string | null }) {
  const subject = `${doc.business.name} — Vehicle Rental Agreement ${doc.number} (${doc.booking.number})`;
  const greeting = doc.client.name ? `Hi ${doc.client.name},` : "Hi,";
  const stage = doc.return.at ? "the return of your rental vehicle" : doc.release.at ? "the release of your rental vehicle" : "your upcoming vehicle release";
  const facts = [
    [doc.vehicle.name, doc.vehicle.plate].filter(Boolean).join(" · ") || null,
    `Release: ${fmtDateTime(doc.release.at ?? doc.booking.startAt)}`,
    `Return: ${fmtDateTime(doc.return.at ?? doc.booking.endAt)}`,
    `Reference: ${doc.number} / ${doc.booking.number}`,
  ].filter((x): x is string => Boolean(x));
  const message = opts.message.trim();
  const contacts = [doc.business.mobile, doc.business.landline, doc.business.email].filter(Boolean).join(" · ");
  const sign = opts.senderName ? `${opts.senderName}\n${doc.business.name}` : doc.business.name;
  const intro = `Please find attached the Vehicle Rental Agreement (VRA) for ${stage}. Please keep it for your records.`;
  const text = [greeting, "", ...(message ? [message, ""] : []), intro, "", ...facts, "", sign, ...(contacts ? [contacts] : [])].join("\n");
  const p = (s: string) => `<p style="margin:0 0 12px">${escapeHtml(s).replace(/\n/g, "<br>")}</p>`;
  const html = [
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">`,
    p(greeting),
    ...(message ? [p(message)] : []),
    p(intro),
    `<p style="margin:0 0 12px">${facts.map(escapeHtml).join("<br>")}</p>`,
    p(sign),
    ...(contacts ? [`<p style="margin:0;color:#555;font-size:12px">${escapeHtml(contacts)}</p>`] : []),
    `</div>`,
  ].join("");
  return { subject, text, html };
}
