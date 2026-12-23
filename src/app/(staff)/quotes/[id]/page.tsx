import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { QuoteDocView } from "@/components/quotes/quote-doc-view";
import { QuoteStatusBadge } from "@/components/quotes/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { bookingsForQuotation } from "@/lib/bookings/queries";
import { inquiryForQuotation } from "@/lib/inquiries/service";
import { can } from "@/lib/permissions";
import { fmtDateTime, fmtPeso, quoteText } from "@/lib/quotes/document";
import { quotationDeliveries } from "@/lib/quotes/email";
import { storedTrips } from "@/lib/quotes/trips";
import { requireQuotesPage } from "@/lib/quotes/page";
import { getQuotation, listVehiclesForQuotes, toDoc } from "@/lib/quotes/service";
import { vehicleCatalog } from "@/lib/pricing/catalog";
import { hourTiersOf } from "@/lib/pricing/hour-tiers";
import { catalogOfCard, getActiveRateCard } from "@/lib/rates/service";
import { getSettings } from "@/lib/settings/service";
import { QuoteEditor } from "../quote-editor";
import { ImportedQuote } from "./imported-quote";
import { DeliveriesCard, SendEmailButton } from "./email";
import { QuoteActions } from "./quote-actions";

export const metadata: Metadata = { title: "Quotation" };

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireQuotesPage();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const q = await getQuotation(id);
  if (!q) notFound();
  const [settings, request] = await Promise.all([getSettings(), inquiryForQuotation(q.id)]);
  const requestBanner = request ? (
    <Alert data-testid="from-request">
      <AlertTitle>
        From website request{" "}
        <Link href={`/inquiries/${request.id}`} className="text-primary underline">
          {request.reference}
        </Link>
      </AlertTitle>
      <AlertDescription className="whitespace-pre-line">
        {request.notes ?? "Check the delivery fee and distance before issuing: the client saw the price without them."}
      </AlertDescription>
    </Alert>
  ) : null;
  const canOverride = can(user, "quotes.override_blacklist");

  // Editable: formal drafts and saved quick estimates.
  if (q.imported) {
    return <ImportedQuote q={q} bookings={await bookingsForQuotation(q.id)} canConvert={can(user, "bookings.manage")} />;
  }

  if ((q.kind === "quick" || q.status === "draft") && q.form) {
    const [vehicles, active] = await Promise.all([listVehiclesForQuotes(), getActiveRateCard()]);
    return (
      <>
        <PageHeader
          title={q.kind === "quick" ? "Quick quotation" : "Draft quotation"}
          description={q.kind === "quick" ? "Saved estimate. Saving again updates it." : "Drafts save automatically. Issue to give it a number."}
        />
        {requestBanner}
        <QuoteEditor
          mode={q.kind}
          id={q.id}
          initial={q.form}
          vehicles={vehicles}
          catalog={vehicleCatalog(active?.data)}
          addOns={{ selfDrive: active?.data.selfDrive.addOns ?? [], withDriver: active?.data.withDriver.addOns ?? [] }}
          hourTiers={{ selfDrive: hourTiersOf(active?.data, "selfDrive"), withDriver: hourTiersOf(active?.data, "withDriver") }}
          initialClient={
            q.client
              ? {
                  id: q.client.id,
                  fullName: q.client.fullName,
                  isBlacklisted: q.client.isBlacklisted,
                  blacklistReason: q.client.blacklistReason,
                  isRepeat: q.client.firstRentalAt !== null,
                  clientType: q.client.clientType,
                }
              : null
          }
          canOverrideBlacklist={canOverride}
          businessName={settings.business.name}
          canRedeem={can(user, "rewards.redeem")}
          validUntil={q.validUntil?.toISOString() ?? null}
          revisedFromNumber={q.revisedFromNumber}
        />
      </>
    );
  }

  const doc = toDoc(q, settings.business, await catalogOfCard(q.rateCardId));
  if (!doc) notFound();
  // Unfolded results: staff also see the mark-up and the standard rate.
  const trips = storedTrips(q);
  const markup = trips.reduce((s, t) => s + t.result.markup, 0);
  const [bookings, deliveries] = await Promise.all([bookingsForQuotation(q.id), q.kind === "formal" ? quotationDeliveries(q.id) : Promise.resolve([])]);
  const emailable = q.kind === "formal" && (q.effective === "issued" || q.effective === "accepted");

  return (
    <>
      <PageHeader
        title={q.number ?? "Quotation"}
        description={
          <span className="flex flex-wrap items-center gap-2 text-base text-foreground">
            <QuoteStatusBadge status={q.effective} kind={q.kind} />
            {q.clientName ?? "No client"} · {q.consultantName ?? "—"}
          </span>
        }
      />
      {requestBanner}
      <QuoteActions
        id={q.id}
        status={q.effective}
        shareToken={q.shareToken}
        text={quoteText(doc)}
        bookings={bookings}
        canConvert={q.kind === "formal" && can(user, "bookings.manage")}
        formal={q.kind === "formal"}
        extra={emailable ? <SendEmailButton id={q.id} defaultTo={q.client?.email ?? ""} /> : null}
      />
      {q.effective === "cancelled" && q.statusNote ? (
        <Alert>
          <AlertTitle>Cancelled</AlertTitle>
          <AlertDescription>
            {q.statusNote}.{" "}
            {q.revisedById ? (
              <Link className="underline" href={`/quotes/${q.revisedById}`}>
                Open the revision
              </Link>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}
      {q.effective === "lost" && q.statusNote ? (
        <Alert>
          <AlertTitle>Lost</AlertTitle>
          <AlertDescription>{q.statusNote}</AlertDescription>
        </Alert>
      ) : null}
      {q.effective === "expired" ? (
        <Alert>
          <AlertTitle>Expired</AlertTitle>
          <AlertDescription>Valid until {q.validUntil ? fmtDateTime(q.validUntil) : "—"}. Revise it to send an updated quotation.</AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <QuoteDocView doc={doc} />
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Internal</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <Info label="Rate card" value={q.rateCardVersion ? `v${q.rateCardVersion} (snapshot)` : "—"} />
            <Info label="Issued" value={q.issuedAt ? fmtDateTime(q.issuedAt) : "—"} />
            {q.revisedFromNumber ? <Info label="Revision of" value={q.revisedFromNumber} /> : null}
            {q.client ? (
              <Info
                label="Client record"
                value={
                  <Link className="underline" href={`/clients/${q.client.id}`}>
                    {q.client.fullName}
                  </Link>
                }
              />
            ) : null}
            {q.blacklistOverrideReason ? (
              <Info label="Blacklist override" value={`${q.blacklistOverrideReason} (${q.overrideByName ?? "—"})`} />
            ) : null}
            {trips.map(({ no, form: f, result: r }) =>
              r.service === "self_drive" && r.standardRental !== null ? (
                <Info
                  key={no}
                  label={`Custom rental rate${trips.length > 1 ? `, trip ${no}` : ""}`}
                  value={`${fmtPeso(f.customRate)} ${f.customRatePer === "month" ? "per month" : "per day"} (standard rental ${fmtPeso(r.standardRental)})\nReason: ${f.customRateReason || "—"}`}
                />
              ) : null,
            )}
            {markup ? <Info label="Mark-up (hidden from the client)" value={`${trips[0].result.inputs.markupBps / 100}% = ${fmtPeso(markup)}`} /> : null}
            <Info label="Notes" value={q.notes || "—"} />
          </CardContent>
        </Card>
      </div>
      {deliveries.length ? <DeliveriesCard deliveries={deliveries} /> : null}
    </>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="label-caps text-muted-foreground">{label}</p>
      <div className="break-words whitespace-pre-wrap">{value}</div>
    </div>
  );
}
