import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { renderProposalPdf } from "@/lib/pdf/proposal";
import { renderQuotationPdf } from "@/lib/pdf/quotation";
import { pdfResponse, wantsInline } from "@/lib/pdf/response";
import { can } from "@/lib/permissions";
import { pdfFileName } from "@/lib/quotes/document";
import { getProposalById } from "@/lib/quotes/proposal";
import { getDocById } from "@/lib/quotes/service";

/**
 * Staff PDF: `GET /api/quotations/[id]/pdf` (PLAN §6.5).
 * `?doc=formal` = the formal quotation letter (formal quotations only);
 * default = the client copy. `?inline=1` opens it for viewing / printing.
 * Any status prints, drafts included (marked DRAFT), as long as it prices.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (user.mustChangePassword || !can(user, "quotes.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const inline = wantsInline(req);

  if (new URL(req.url).searchParams.get("doc") === "formal") {
    const proposal = await getProposalById(id);
    if (!proposal) return NextResponse.json({ error: "Not found, or not priced yet" }, { status: 404 });
    if (proposal.doc.kind !== "formal") return NextResponse.json({ error: "Estimates have no formal quotation. Make it formal first." }, { status: 409 });
    return pdfResponse(await renderProposalPdf(proposal), pdfFileName(proposal.doc, new Date(), "formal"), "noindex", inline);
  }

  const found = await getDocById(id);
  if (!found) return NextResponse.json({ error: "Not found, or not priced yet" }, { status: 404 });
  return pdfResponse(await renderQuotationPdf(found.doc), pdfFileName(found.doc), "noindex", inline);
}
