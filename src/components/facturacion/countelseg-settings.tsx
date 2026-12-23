"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { InvoiceCard } from "@/components/facturacion/invoice-card";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select-field";
import { toastManager } from "@/components/ui/toast";

type Config = NonNullable<ReturnType<typeof useQuery<typeof api.countelseg.publico.config>>>;

/** Configuración de la facturación electrónica con COUNTELSEG. */
export function CountelsegSettings({ orgId }: { orgId: Id<"organizations"> }) {
  const config = useQuery(api.countelseg.publico.config, { orgId });
  const porRevisar = useQuery(api.countelseg.publico.porRevisar, { orgId });
  if (!config) return null;
  return (
    <div className="space-y-4 rounded-xl border bg-card p-5">
      <h3 className="text-base font-semibold">Facturación electrónica · COUNTELSEG</h3>
      <ConfigForm key={`${config.ambiente}-${config.hasToken}`} orgId={orgId} config={config} />
      {(porRevisar?.length ?? 0) > 0 && (
        <div className="space-y-2 border-t pt-4">
          <p className="text-sm font-medium">Facturas por revisar</p>
          {porRevisar!.map((factura) => (
            <InvoiceCard key={factura._id} factura={factura} isOwner={config.isOwner} />
          ))}
        </div>
      )}
    </div>
  );
}

function ConfigForm({ orgId, config }: { orgId: Id<"organizations">; config: Config }) {
  const save = useMutation(api.countelseg.publico.saveConfig);
  const [ambiente, setAmbiente] = useState(config.ambiente);
  const [establecimiento, setEstablecimiento] = useState(config.establecimiento);
  const [puntoEmision, setPuntoEmision] = useState(config.puntoEmision);
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await save({ orgId, ambiente, establecimiento, puntoEmision, token: token || undefined });
      setToken("");
      toastManager.add({ type: "success", title: "Guardado" });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset disabled={!config.isOwner} className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label>Ambiente</Label>
          <SelectField label="Ambiente" className="w-full" value={ambiente} options={[{ value: "PRUEBAS", label: "Pruebas" }, { value: "PRODUCCION", label: "Producción" }]} onChange={setAmbiente} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cs-estab">Establecimiento</Label>
          <Input id="cs-estab" inputMode="numeric" maxLength={3} value={establecimiento} onChange={(e) => setEstablecimiento(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cs-punto">Punto de emisión</Label>
          <Input id="cs-punto" inputMode="numeric" maxLength={3} value={puntoEmision} onChange={(e) => setPuntoEmision(e.target.value)} />
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="cs-token">Token</Label>
          <Input id="cs-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={config.hasToken ? "Guardado · pega otro para cambiarlo" : "Pega el token de COUNTELSEG"} />
        </div>
      </fieldset>
      {config.isOwner ? (
        <Button type="submit" size="sm" loading={saving}>Guardar facturación</Button>
      ) : (
        <p className="text-xs text-muted-foreground">Solo el propietario puede cambiarlo.</p>
      )}
    </form>
  );
}
