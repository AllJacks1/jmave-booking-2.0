import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { pdfResponse, wantsInline } from "@/lib/pdf/response";
import { renderVraPdf } from "@/lib/pdf/vra";
import { can } from "@/lib/permissions";
import { vraFileName } from "@/lib/vra/document";
import { getVraDoc } from "@/lib/vra/service";

/** VRA PDF: `GET /api/bookings/[id]/vra` (every role that does turnover). `?inline=1` opens it for printing. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (user.mustChangePassword || !can(user, "bookings.vra")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const doc = await getVraDoc(id);
  if (!doc) return NextResponse.json({ error: "Not found, or no VRA generated yet" }, { status: 404 });
  return pdfResponse(await renderVraPdf(doc), vraFileName(doc), "noindex", wantsInline(req));
}
