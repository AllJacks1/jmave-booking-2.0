/**
 * Formal quotation (proposal letter + Annex A "Vehicle Rental Proposal"),
 * modelled on the formal quotation J-MaVe sends to corporate clients. Staff
 * only: unlike the client copy it carries the addressee's contact details,
 * read from the client record when the PDF is made.
 */
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clients } from "@/db/schema";
import type { QuoteDoc } from "./document";
import { getDocById } from "./service";

export type Addressee = {
  /** Company (corporate clients) — the letter's first line. */
  company: string | null;
  contactName: string | null;
  designation: string | null;
  address: string | null;
  email: string | null;
  /** E.164. */
  phone: string | null;
};

export type ProposalDoc = { doc: QuoteDoc; to: Addressee };

export async function getProposalById(id: string): Promise<ProposalDoc | null> {
  const found = await getDocById(id);
  if (!found) return null;
  const { row, doc } = found;
  const [c] = row.clientId
    ? await db
        .select({ fullName: clients.fullName, companyName: clients.companyName, address: clients.address, email: clients.email, phone: clients.phone })
        .from(clients)
        .where(eq(clients.id, row.clientId))
    : [];
  return {
    doc,
    to: {
      company: c?.companyName?.trim() || null,
      contactName: doc.clientName ?? c?.fullName ?? null,
      designation: doc.form.contactDesignation?.trim() || null,
      address: c?.address?.trim() || null,
      email: c?.email ?? null,
      phone: c?.phone ?? null,
    },
  };
}
