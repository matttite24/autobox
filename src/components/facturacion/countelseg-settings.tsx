"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { InvoiceCard } from "@/components/facturacion/invoice-card";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select-field";
import { toastManager } from "@/components/ui/toast";

type Cuenta = FunctionReturnType<typeof api.countelseg.publico.cuentas>["cuentas"][number];

/** Cuentas de facturación electrónica (COUNTELSEG): una por cada RUC o punto de emisión. */
export function CountelsegSettings({ orgId }: { orgId: Id<"organizations"> }) {
  const config = useQuery(api.countelseg.publico.cuentas, { orgId });
  const porRevisar = useQuery(api.countelseg.publico.porRevisar, { orgId });
  const quitar = useMutation(api.countelseg.publico.quitarCuenta);
  // "nueva", el id de la que se edita, o nada
  const [editando, setEditando] = useState<string | null>(null);
  if (!config) return null;
  const { cuentas, isOwner } = config;

  return (
    <div className="space-y-4 rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold">Facturación electrónica · COUNTELSEG</h3>
        {isOwner && editando !== "nueva" && (
          <Button type="button" size="sm" variant="outline" onClick={() => setEditando("nueva")}>Añadir cuenta</Button>
        )}
      </div>

      {cuentas.length === 0 && editando !== "nueva" && <p className="text-sm text-muted-foreground">No hay cuentas registradas.</p>}

      {cuentas.map((cuenta) =>
        editando === cuenta._id ? (
          <CuentaForm key={cuenta._id} orgId={orgId} cuenta={cuenta} onClose={() => setEditando(null)} />
        ) : (
          <div key={cuenta._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
            <div className="min-w-0">
              <p className="flex items-center gap-2 font-medium">
                {cuenta.nombre}
                {cuenta.ambiente === "PRUEBAS" && <Badge variant="warning" size="sm">Pruebas</Badge>}
              </p>
              <p className="text-xs text-muted-foreground">RUC {cuenta.ruc} · {cuenta.establecimiento}-{cuenta.puntoEmision}</p>
            </div>
            {isOwner && (
              <div className="flex items-center gap-1">
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditando(cuenta._id)}>Editar</Button>
                <ConfirmDeleteButton
                  label={`Quitar la cuenta ${cuenta.nombre}`}
                  onConfirm={async () => {
                    try {
                      await quitar({ cuentaId: cuenta._id });
                    } catch (error) {
                      toastManager.add({ type: "error", title: "No se pudo quitar", description: errorMessage(error, "Inténtalo de nuevo.") });
                    }
                  }}
                />
              </div>
            )}
          </div>
        ),
      )}

      {editando === "nueva" && <CuentaForm orgId={orgId} onClose={() => setEditando(null)} />}
      {!isOwner && <p className="text-xs text-muted-foreground">Solo el propietario puede cambiarlas.</p>}

      {(porRevisar?.length ?? 0) > 0 && (
        <div className="space-y-2 border-t pt-4">
          <p className="text-sm font-medium">Facturas por revisar</p>
          {porRevisar!.map((factura) => (
            <InvoiceCard key={factura._id} factura={factura} isOwner={isOwner} />
          ))}
        </div>
      )}
    </div>
  );
}

function CuentaForm({ orgId, cuenta, onClose }: { orgId: Id<"organizations">; cuenta?: Cuenta; onClose: () => void }) {
  const save = useMutation(api.countelseg.publico.guardarCuenta);
  const [nombre, setNombre] = useState(cuenta?.nombre ?? "");
  const [ruc, setRuc] = useState(cuenta?.ruc ?? "");
  const [ambiente, setAmbiente] = useState<Cuenta["ambiente"]>(cuenta?.ambiente ?? "PRUEBAS");
  const [establecimiento, setEstablecimiento] = useState(cuenta?.establecimiento ?? "001");
  const [puntoEmision, setPuntoEmision] = useState(cuenta?.puntoEmision ?? "001");
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await save({ orgId, cuentaId: cuenta?._id, nombre, ruc, ambiente, establecimiento, puntoEmision, token: token || undefined });
      toastManager.add({ type: "success", title: "Guardado" });
      onClose();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border bg-muted/20 p-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="cs-nombre">Nombre</Label>
          <Input id="cs-nombre" maxLength={40} placeholder="Cómo la reconoces al facturar" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cs-ruc">RUC</Label>
          <Input id="cs-ruc" inputMode="numeric" maxLength={13} value={ruc} onChange={(e) => setRuc(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Ambiente</Label>
          <SelectField label="Ambiente" className="w-full" value={ambiente} options={[{ value: "PRUEBAS", label: "Pruebas" }, { value: "PRODUCCION", label: "Producción" }]} onChange={setAmbiente} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="cs-estab">Establec.</Label>
            <Input id="cs-estab" inputMode="numeric" maxLength={3} value={establecimiento} onChange={(e) => setEstablecimiento(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cs-punto">Punto</Label>
            <Input id="cs-punto" inputMode="numeric" maxLength={3} value={puntoEmision} onChange={(e) => setPuntoEmision(e.target.value)} />
          </div>
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="cs-token">Token</Label>
          <Input id="cs-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={cuenta?.hasToken ? "Guardado · pega otro para cambiarlo" : "Pega el token de COUNTELSEG"} />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancelar</Button>
        <Button type="submit" size="sm" loading={saving}>Guardar cuenta</Button>
      </div>
    </form>
  );
}
