"use client";

import { useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import readXlsxFile from "read-excel-file/browser";
import { TrashIcon, UploadIcon } from "@/components/icons";
import { useAllPeople } from "@/hooks/use-people";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { linker, parseLegacyOrders } from "@convex/lib/legacyOrders";
import * as money from "@convex/lib/money";
import { FileDrop } from "@/components/import/file-drop";
import { ImportSummary } from "@/components/import/import-review";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const BATCH = 100;

type Parsed = ReturnType<typeof parseLegacyOrders>;

function ImportLegacy({ orgId, hasOrders, onClose }: { orgId: Id<"organizations">; hasOrders: boolean; onClose: () => void }) {
  const clients = useAllPeople(orgId);
  const vehicles = useQuery(api.vehicles.get, { orgId });
  // Se pide una sola vez al elegir el archivo: suscribirse releería todo el historial tras cada tanda
  const convex = useConvex();
  const [existing, setExisting] = useState<{ number: string }[]>();
  const fetchExisting = () => convex.query(api.legacyOrders.list, { orgId }).then(setExisting);
  const importBatch = useMutation(api.legacyOrders.importBatch);
  const removeBatch = useMutation(api.legacyOrders.removeBatch);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ created: number; updated: number } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  // Se enlaza en pantalla para mostrar el resultado antes de guardar nada
  let linked: { data: Parameters<typeof importBatch>[0]["orders"][number]; hasClient: boolean; hasVehicle: boolean }[] = [];
  if (parsed && clients && vehicles) {
    const link = linker(clients, vehicles);
    linked = parsed.orders.map((order) => {
      const { customerPhone, serial, make, model, ...rest } = order;
      const { client, vehicle } = link({ ...order, customerPhone, serial, make, model });
      // Los códigos «9-0000» del sistema anterior no son placas
      const plate = vehicle?.plate || (/^9-/.test(order.plate) ? "" : order.plate);
      const vehicleName = vehicle ? `${vehicle.make} ${vehicle.model}` : [make, model].filter(Boolean).join(" ");
      return { data: { ...rest, plate, vehicleName, clientId: client?._id, vehicleId: vehicle?._id }, hasClient: Boolean(client), hasVehicle: Boolean(vehicle) };
    });
  }
  const range = parsed?.orders.map((o) => o.number).sort((a, b) => a.localeCompare(b, "es", { numeric: true })) ?? [];
  const known = new Set(existing?.map((o) => o.number));
  const updates = linked.filter((l) => known.has(l.data.number)).length;

  const handleFile = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Usa un archivo .xlsx. Si es .xls, guárdalo primero como .xlsx.");
      if (file.size > 5 * 1024 * 1024) throw new Error("El archivo pesa más de 5 MB.");
      await fetchExisting();
      const [sheet] = await readXlsxFile(file);
      const next = parseLegacyOrders(sheet.data);
      if (next.orders.length === 0) throw new Error("No se encontraron órdenes en el archivo.");
      setParsed(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo leer el archivo.");
    } finally {
      setBusy(false);
    }
  };

  const run = async (action: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const handleImport = () => run(async () => {
    const total = { created: 0, updated: 0 };
    for (let i = 0; i < linked.length; i += BATCH) {
      const res = await importBatch({ orgId, orders: linked.slice(i, i + BATCH).map((l) => l.data) });
      total.created += res.created;
      total.updated += res.updated;
    }
    setResult(total);
  }, "No se pudo importar. Puedes repetirlo: no se duplican.");

  const handleRemove = () => run(async () => {
    while ((await removeBatch({ orgId })) > 0);
    onClose();
  }, "No se pudieron borrar.");

  return (
    <>
      <DialogHeader>
        <DialogTitle>{result ? "Importación terminada" : "Importar órdenes anteriores"}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
        <div className="space-y-4 text-sm">
          {error && <Alert variant="error"><AlertDescription>{error}</AlertDescription></Alert>}
          {!parsed && !result && <FileDrop onFile={handleFile} busy={busy} />}
          {parsed && !result && (
            <>
              <ImportSummary
                items={[
                  ["Órdenes", linked.length],
                  ["Ya importadas", updates],
                  ["Sin cliente vinculado", linked.filter((l) => !l.hasClient).length],
                  ["Sin vehículo vinculado", linked.filter((l) => !l.hasVehicle).length],
                ]}
              />
              <p>
                {range[0]} a {range.at(-1)} · Total {money.format(money.sum(parsed.orders.map((o) => o.total)))} · Pagado {money.format(money.sum(parsed.orders.map((o) => o.paid)))}
              </p>
              <p className="text-muted-foreground">Solo para consulta: no mueve stock ni caja. Las no vinculadas se registran con el nombre y la placa del archivo.</p>
              {parsed.problems.length > 0 && (
                <Alert variant="warning">
                  <AlertDescription>
                    <p>{parsed.problems.length} filas no entran:</p>
                    {parsed.problems.slice(0, 5).map((problem) => <p key={problem}>{problem}</p>)}
                  </AlertDescription>
                </Alert>
              )}
            </>
          )}
          {result && <ImportSummary items={[["Creadas", result.created], ["Actualizadas", result.updated]]} />}
        </div>
      </DialogPanel>
      <DialogFooter>
        {!parsed && !result && hasOrders && (
          <Button variant="ghost" className="sm:me-auto" loading={busy} onClick={() => (confirmRemove ? handleRemove() : setConfirmRemove(true))}>
            <TrashIcon className="size-4" /> {confirmRemove ? "Sí, borrar todas las importadas" : "Borrar importación"}
          </Button>
        )}
        {parsed && !result && (
          <>
            <Button variant="outline" disabled={busy} onClick={() => setParsed(null)}>Atrás</Button>
            <Button loading={busy} disabled={!clients || !vehicles || !existing} onClick={handleImport}>Importar {linked.length}</Button>
          </>
        )}
        {result && <Button onClick={onClose}>Listo</Button>}
      </DialogFooter>
    </>
  );
}

export function ImportLegacyDialog({ orgId, hasOrders }: { orgId: Id<"organizations">; hasOrders: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} disablePointerDismissal>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className="shrink-0 gap-2" aria-label="Importar">
            <UploadIcon className="size-4" />
            <span className="hidden sm:inline">Importar</span>
          </Button>
        }
      />
      <DialogPopup className="sm:max-w-2xl">
        {open && <ImportLegacy orgId={orgId} hasOrders={hasOrders} onClose={() => setOpen(false)} />}
      </DialogPopup>
    </Dialog>
  );
}
