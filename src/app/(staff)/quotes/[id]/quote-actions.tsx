"use client";

import { CalendarCheckIcon, CalendarPlusIcon, CheckIcon, ClipboardCopyIcon, FileDownIcon, FileTextIcon, LinkIcon, PencilIcon, PrinterIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { EffectiveStatus } from "@/lib/quotes/document";
import { convertToBookingAction } from "../../bookings/actions";
import { markAcceptedAction, markLostAction, reviseQuotationAction } from "../actions";

/** Actions on an issued (read-only) quotation. */
export function QuoteActions({
  id,
  status,
  shareToken,
  text,
  bookings,
  canConvert,
  imported = false,
  formal = false,
  extra,
}: {
  id: string;
  status: EffectiveStatus;
  shareToken: string | null;
  text: string;
  /** Bookings made from the quotation: one per trip. */
  bookings: { id: string; number: string }[];
  canConvert: boolean;
  /** Imported history quotation: no PDF, share link, copy text or revise. */
  imported?: boolean;
  /** Formal quotation: also offers the formal quotation letter (Annex A). */
  formal?: boolean;
  /** More buttons (e.g. Send by email). */
  extra?: React.ReactNode;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);
  const [reason, setReason] = useState("");
  const open = status === "issued";
  const revisable = !imported && status !== "cancelled" && status !== "draft";

  async function act<T>(f: () => Promise<{ ok: true; data: T } | { ok: false; error: string }>, done: (d: T) => void) {
    setBusy(true);
    const r = await f();
    setBusy(false);
    if (!r.ok) return void toast.error(r.error);
    done(r.data);
  }

  const copy = async (value: string, msg: string) => {
    await navigator.clipboard.writeText(value);
    toast.success(msg);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-card p-2 ring-1 ring-border" role="toolbar" aria-label="Quotation actions">
      {bookings.map((b) => (
        <Button key={b.id} asChild variant={bookings.length > 1 ? "outline" : "default"}>
          <Link href={`/bookings/${b.id}`}>
            <CalendarCheckIcon />
            {bookings.length > 1 ? b.number : "Open booking"}
          </Link>
        </Button>
      ))}
      {(open || status === "accepted") && canConvert && !bookings.length ? (
        <Button
          disabled={busy}
          onClick={() =>
            act(
              () => convertToBookingAction({ quotationId: id }),
              (d) => {
                if (d.count > 1) {
                  // Stay here: the toolbar now links to each trip's booking.
                  toast.success(`${d.count} bookings created, one per trip`);
                  router.refresh();
                  return;
                }
                toast.success(`Booking ${d.number} created`);
                router.push(`/bookings/${d.id}`);
              },
            )
          }
        >
          <CalendarPlusIcon />
          Convert to booking
        </Button>
      ) : null}
      {imported ? null : (
        <>
      <Button asChild variant={bookings.length || (open && canConvert) ? "secondary" : "default"}>
        <a href={`/api/quotations/${id}/pdf`} download title="Download the client copy">
          <FileDownIcon />
          {formal ? "Client copy" : "PDF"}
        </a>
      </Button>
      <Button asChild variant="secondary">
        <a href={`/api/quotations/${id}/pdf?inline=1`} target="_blank" rel="noopener" title="Open the client copy to view or print">
          <PrinterIcon />
          Print
        </a>
      </Button>
      {formal ? (
        <Button asChild variant="secondary">
          <a href={`/api/quotations/${id}/pdf?doc=formal`} download title="Download the formal quotation letter with Annex A">
            <FileTextIcon />
            Formal quotation
          </a>
        </Button>
      ) : null}
      {shareToken ? (
        <Button variant="secondary" onClick={() => copy(`${window.location.origin}/q/${shareToken}`, "Share link copied")}>
          <LinkIcon />
          Copy share link
        </Button>
      ) : null}
      <Button variant="secondary" onClick={() => copy(text, "Copied. Paste it into Messenger or WhatsApp.")}>
        <ClipboardCopyIcon />
        Copy text
      </Button>
        </>
      )}
      {extra}
      <div className="flex flex-wrap gap-2 sm:ml-auto">
      {revisable ? (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => act(() => reviseQuotationAction({ id }), (d) => router.push(`/quotes/${d.id}`))}
        >
          <PencilIcon />
          Revise
        </Button>
      ) : null}
      {open ? (
        <>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              act(
                () => markAcceptedAction({ id }),
                () => {
                  toast.success("Marked accepted");
                  router.refresh();
                },
              )
            }
          >
            <CheckIcon />
            Mark accepted
          </Button>
        </>
      ) : null}
      {open || status === "expired" ? (
        <Button variant="destructive" disabled={busy} onClick={() => setLostOpen(true)}>
          <XIcon />
          Mark lost
        </Button>
      ) : null}
      </div>
      <Dialog open={lostOpen} onOpenChange={setLostOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark as lost</DialogTitle>
            <DialogDescription>Why did the client not go ahead?</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="lost-reason">Reason</Label>
            <Textarea id="lost-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
          </div>
          <DialogFooter>
            <Button
              disabled={!reason.trim() || busy}
              onClick={() =>
                act(
                  () => markLostAction({ id, reason: reason.trim() }),
                  () => {
                    setLostOpen(false);
                    toast.success("Marked lost");
                    router.refresh();
                  },
                )
              }
            >
              Mark lost
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
