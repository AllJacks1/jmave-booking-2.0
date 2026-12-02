/**
 * Attachment resolver for outbox emails: renders the PDF when the email is
 * sent — the quotation (client copy or formal letter) from its stored
 * result, the VRA from the booking as it is now.
 */
import type { AttachmentResolver } from "@/lib/email/outbox-handler";
import { renderProposalPdf } from "@/lib/pdf/proposal";
import { renderQuotationPdf } from "@/lib/pdf/quotation";
import { renderVraPdf } from "@/lib/pdf/vra";
import { getProposalById } from "@/lib/quotes/proposal";
import { getDocById } from "@/lib/quotes/service";
import { getVraDoc } from "@/lib/vra/service";

export const resolveAttachment: AttachmentResolver = async (ref) => {
  if (ref.kind === "vra_pdf") {
    const doc = await getVraDoc(ref.bookingId);
    if (!doc) throw new Error(`Booking ${ref.bookingId} not found or has no VRA.`);
    return renderVraPdf(doc);
  }
  if (ref.variant === "formal") {
    const p = await getProposalById(ref.quotationId);
    if (!p || !p.doc.number) throw new Error(`Quotation ${ref.quotationId} not found or not issued.`);
    return renderProposalPdf(p);
  }
  const found = await getDocById(ref.quotationId);
  if (!found || !found.row.issuedAt) throw new Error(`Quotation ${ref.quotationId} not found or not issued.`);
  return renderQuotationPdf(found.doc);
};
