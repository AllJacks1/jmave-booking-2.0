"use client";

import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { VehicleRow } from "@/db/schema";
import { FUEL_TYPE_LABELS, OWNERSHIP_LABELS } from "@/lib/fleet/schema";
import { bodyTypeLabel, categoryLabel, type VehicleCatalog } from "@/lib/pricing/catalog";
import { publicCategory } from "@/lib/public/quote-form";
import { deleteVehicleAction } from "./actions";
import { VehicleFormDialog } from "./vehicle-form-dialog";

export type VehicleItem = Omit<VehicleRow, "createdAt" | "updatedAt"> & { createdAt: string; updatedAt: string };

export function FleetTable({
  vehicles,
  canEdit,
  canDelete,
  catalog,
}: {
  vehicles: VehicleItem[];
  canEdit: boolean;
  canDelete: boolean;
  /** Vehicle rows of the active rate card. */
  catalog: VehicleCatalog;
}) {
  const [editing, setEditing] = useState<VehicleItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const activeCount = vehicles.filter((v) => v.active).length;
  const showActions = canEdit || canDelete;

  async function onDelete(v: VehicleItem) {
    if (!confirm(`Delete ${v.displayName}${v.plate ? ` (${v.plate})` : ""}? This cannot be undone.`)) return;
    setDeletingId(v.id);
    const result = await deleteVehicleAction({ id: v.id });
    setDeletingId(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Vehicle deleted");
  }

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {activeCount} active of {vehicles.length}
        </p>
        {canEdit ? (
          <Button onClick={() => setCreating(true)}>
            <PlusIcon />
            Add vehicle
          </Button>
        ) : null}
      </div>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">#</TableHead>
              <TableHead>Vehicle</TableHead>
              <TableHead>Plate</TableHead>
              <TableHead>Body</TableHead>
              <TableHead className="hidden md:table-cell">Fuel</TableHead>
              <TableHead className="hidden md:table-cell">Tank</TableHead>
              <TableHead>Ownership</TableHead>
              <TableHead>Status</TableHead>
              {showActions ? <TableHead className="w-12" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {vehicles.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-muted-foreground">
                  No vehicles yet. Import the booking workbook or add one.
                </TableCell>
              </TableRow>
            ) : null}
            {vehicles.map((v) => (
              <TableRow key={v.id} className={v.active ? undefined : "text-muted-foreground"}>
                <TableCell className="tabular-nums">{v.sortOrder}</TableCell>
                <TableCell>
                  <div className="font-medium">{v.displayName}</div>
                  <div className="text-xs text-muted-foreground">
                    {[v.make, v.model, v.year, v.color, v.transmission].filter(Boolean).join(" · ")}
                  </div>
                </TableCell>
                <TableCell className="code-id text-xs">{v.plate ?? "—"}</TableCell>
                <TableCell>
                  {v.bodyType ? bodyTypeLabel(catalog, v.bodyType) : <Badge variant="destructive">Missing</Badge>}
                  {v.category && v.bodyType ? (
                    <span className="text-xs text-muted-foreground"> · {categoryLabel(catalog, v.bodyType, v.category)}</span>
                  ) : null}
                  {v.active && !publicCategory(v, catalog).ok && v.listedPublicly ? (
                    <div className="text-xs text-destructive">Not on booking page: set the rate category</div>
                  ) : null}
                  {!v.listedPublicly ? <div className="text-xs text-muted-foreground">Hidden from booking page</div> : null}
                </TableCell>
                <TableCell className="hidden md:table-cell">{v.fuelType ? FUEL_TYPE_LABELS[v.fuelType] : "—"}</TableCell>
                <TableCell className="hidden tabular-nums md:table-cell">{v.tankCapacityL ? `${v.tankCapacityL} L` : "—"}</TableCell>
                <TableCell>
                  {OWNERSHIP_LABELS[v.ownership]}
                  {v.operatorName ? <div className="text-xs text-muted-foreground">{v.operatorName}</div> : null}
                </TableCell>
                <TableCell>{v.active ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Inactive</Badge>}</TableCell>
                {showActions ? (
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {canEdit ? (
                        <Button variant="ghost" size="icon" aria-label={`Edit ${v.displayName}`} onClick={() => setEditing(v)}>
                          <PencilIcon />
                        </Button>
                      ) : null}
                      {canDelete ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive"
                          aria-label={`Delete ${v.displayName}`}
                          disabled={deletingId === v.id}
                          onClick={() => onDelete(v)}
                        >
                          <Trash2Icon />
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {canEdit && creating ? (
        <VehicleFormDialog open onOpenChange={setCreating} nextSortOrder={Math.max(0, ...vehicles.map((v) => v.sortOrder)) + 10} catalog={catalog} />
      ) : null}
      {canEdit && editing ? <VehicleFormDialog open onOpenChange={(o) => !o && setEditing(null)} vehicle={editing} catalog={catalog} /> : null}
    </>
  );
}
