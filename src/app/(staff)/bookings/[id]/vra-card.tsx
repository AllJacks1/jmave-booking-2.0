"use client";

import { FileDownIcon, FileSignatureIcon, MailIcon, PrinterIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { generateVraAction, sendVraEmailAction } from "../actions";

/**
 * Vehicle Rental Agreement on the booking page: generate it once (it
 * takes the next VRA number), then view/print, download or email it at
 * release and again at return (the PDF always shows the latest readings).
 */
export function VraCard({
  bookingId,
  vraNumber,
  issuedText,
  allowed,
  defaultTo,
}: {
  bookingId: string;
  vraNumber: string | null;
  issuedText: string | null;
  /** Booking is confirmed or later. */
  allowed: boolean;
  defaultTo: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(defaultTo);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const pdf = `/api/bookings/${bookingId}/vra`;

  async function generate(print: boolean) {
    // Open the tab inside the click so pop-up blockers allow it.
    const tab = print ? window.open("about:blank", "_blank") : null;
    setBusy(true);
    const r = await generateVraAction({ bookingId });
    setBusy(false);
    if (!r.ok) {
      tab?.close();
      toast.error(r.error);
      return;
    }
    if (tab) tab.location.href = `${pdf}?inline=1`;
    toast.success(r.data.created ? `VRA ${r.data.number} generated` : `VRA ${r.data.number}`);
    router.refresh();
  }

  async function send() {
    setBusy(true);
    setError(null);
    const r = await sendVraEmailAction({ bookingId, to, message });
    setBusy(false);
    if (!r.ok) {
      setError(r.fieldErrors?.to?.[0] ?? r.error);
      return;
    }
    setOpen(false);
    setMessage("");
    toast.success("VRA email queued. Its delivery status shows on this page.");
    router.refresh();
  }

  return (
    <Card id="vra" data-testid="vra-card">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2">
          Vehicle Rental Agreement
          {vraNumber ? <span className="code-id text-sm">{vraNumber}</span> : null}
        </CardTitle>
        <CardDescription>
          {vraNumber
            ? `Generated ${issuedText ?? ""}. Print it for signing at release and return; it always shows the latest readings and charges.`
            : allowed
              ? "Generate the VRA for the vehicle turnover. It takes the next VRA number."
              : "Available once the booking is confirmed."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {vraNumber ? (
          <>
            <Button asChild>
              <a href={`${pdf}?inline=1`} target="_blank" rel="noopener">
                <PrinterIcon />
                View / print VRA
              </a>
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button asChild variant="secondary">
                <a href={pdf} download>
                  <FileDownIcon />
                  Download
                </a>
              </Button>
              <Button variant="secondary" onClick={() => setOpen(true)} disabled={busy}>
                <MailIcon />
                Email
              </Button>
            </div>
          </>
        ) : (
          <>
            <Button onClick={() => generate(true)} disabled={!allowed || busy}>
              <FileSignatureIcon />
              Generate and print VRA
            </Button>
            <Button variant="secondary" onClick={() => generate(false)} disabled={!allowed || busy}>
              Generate only
            </Button>
          </>
        )}
      </CardContent>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Email the VRA</DialogTitle>
            <DialogDescription>{vraNumber} is attached as a PDF. The email is sent in the background.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="vra-to">Recipient</Label>
              <Input id="vra-to" type="email" value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={Boolean(error)} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="vra-message">Message (optional)</Label>
              <Textarea id="vra-message" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
          </div>
          <DialogFooter>
            <Button disabled={busy || !to.trim()} onClick={send}>
              <MailIcon />
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
