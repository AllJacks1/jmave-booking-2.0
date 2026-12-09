import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/placeholders";
import { requirePage } from "@/lib/auth/page";
import { getActiveRateCard, getRateCard, vehicleRowUsage } from "@/lib/rates/service";
import { RateCardEditor } from "./rate-card-editor";

export const metadata: Metadata = { title: "Edit rate card" };

export default async function EditRateCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { allowed } = await requirePage("rates.edit");
  if (!allowed) return <NoAccess />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [card, active, usage] = await Promise.all([getRateCard(id), getActiveRateCard(), vehicleRowUsage()]);
  if (!card) notFound();
  if (card.status === "archived") redirect(`/rates/${id}`);
  const isActive = card.status === "active";

  return (
    <>
      <PageHeader
        title={`Edit v${card.version}`}
        description={
          isActive
            ? `Active card. Saving creates the next version and makes it active at once; v${card.version} is archived, so quotations and bookings already priced with it keep their numbers. Highlighted cells are your changes.`
            : `Amounts in pesos, percentages in %. Highlighted cells differ from ${active ? `active v${active.version}` : "the starting values"}.`
        }
      />
      <RateCardEditor
        id={card.id}
        version={card.version}
        mode={isActive ? "active" : "draft"}
        name={card.name}
        notes={card.notes ?? ""}
        data={card.data}
        compareTo={isActive ? card.data : (active?.data ?? card.data)}
        usage={usage}
      />
    </>
  );
}
