import type { Metadata } from "next";
import { formatPhPhone } from "@/lib/phone";
import { terminalFeeBpsOf } from "@/lib/settings/schema";
import { getSettings } from "@/lib/settings/service";
import { manilaDateKey } from "@/lib/time";
import { BookingWizard, ContactList, type BusinessContact } from "./booking-wizard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { absolute: "Book a car · J-MaVe Cars" },
  description: "Check available cars and prices for your dates and send a booking request. Self-Drive and With Driver car rental in Davao City.",
  robots: { index: true, follow: true },
};

/**
 * Public booking page (Phase 4). No login. `?embed=1` hides the header and
 * footer for an iframe on the company website (see Settings → Embed).
 */
export default async function BookPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const embed = sp.embed === "1";
  const settings = await getSettings();
  const b = settings.business;
  const business: BusinessContact = {
    name: b.name,
    mobile: formatPhPhone(b.mobile),
    landline: formatPhPhone(b.landline),
    email: b.email,
    address: b.address,
  };
  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim() || null;
  const wizard = <BookingWizard siteKey={siteKey} business={business} embed={embed} today={manilaDateKey(new Date())} terminalFeeBps={terminalFeeBpsOf(settings)} />;

  if (embed) return <main className="p-3 sm:p-4">{wizard}</main>;
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b border-border">
        <div className="mx-auto flex h-20 w-full max-w-5xl items-center gap-3 px-4">
          <a href="https://www.jmavecars.com/" className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- small static brand mark */}
            <img src="/brand/jmave-pin.png" alt="" width={34} height={42} className="h-10 w-auto" />
            <span className="flex flex-col leading-none">
              <span className="text-xl font-bold tracking-wide uppercase">J-Mave Cars</span>
              <span className="mt-1 text-[0.7rem] text-muted-foreground">Convenience &amp; Quality Combined</span>
            </span>
          </a>
          <a href={`tel:${b.mobile}`} className="ml-auto text-sm font-semibold text-primary hover:underline">
            {business.mobile}
          </a>
        </div>
      </header>
      <section className="border-b border-border bg-[radial-gradient(ellipse_at_top,rgb(220_165_74/0.16),transparent_65%)]">
        <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-3 px-4 pt-12 pb-10 text-center">
          <p className="jm-eyebrow">Your trusted car rental</p>
          <p className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Explore Davao with J-Mave Cars</p>
          <p className="max-w-md text-muted-foreground">Self-Drive and With Driver car rental in Davao City. See prices for your dates in a minute.</p>
        </div>
      </section>
      <main className="flex-1 px-4 py-10">{wizard}</main>
      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-8 sm:flex-row sm:justify-between">
          <div className="flex flex-col gap-3">
            <p className="jm-eyebrow">Contact us</p>
            <ContactList business={business} />
          </div>
          <a href="/book/privacy" className="text-sm text-muted-foreground underline sm:self-end">
            Privacy notice
          </a>
        </div>
      </footer>
    </div>
  );
}
