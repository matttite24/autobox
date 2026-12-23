"use client";

import { useState } from "react";
import { SelectField } from "@/components/ui/select-field";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import { ViewIcon, ViewOffSlashIcon, CheckmarkCircle01Icon, Alert01Icon } from "hugeicons-react";

type DatilConfig = {
  datilApiKey?: string;
  datilCertPassword?: string;
  datilAmbiente?: 1 | 2;
  datilEstablecimiento?: string;
  datilPuntoEmision?: string;
  datilObligadoContabilidad?: "SI" | "NO";
};

type Props = {
  visible: boolean;
  formId?: string;
  title: string;
  description: string;
  commercialName: string;
  fiscalName: string;
  taxRate: number;
  zeroTaxRate: number;
  currency: string;
  roundingMode: "none" | "nearest" | "up" | "down";
  datilConfig: DatilConfig;
  onSave: (next: {
    commercialName: string;
    fiscalName?: string;
    taxRate: number;
    zeroTaxRate: number;
    roundingMode: "none" | "nearest" | "up" | "down";
    currency: string;
  }) => Promise<void>;
  onSaveDatil: (config: DatilConfig) => Promise<void>;
};

export function FiscalSettingsSection({
  visible, formId, title, description,
  commercialName, fiscalName, taxRate, zeroTaxRate, currency, roundingMode,
  datilConfig, onSave, onSaveDatil,
}: Props) {
  const [saving, setSaving] = useState(false);
  const [savingDatil, setSavingDatil] = useState(false);
  const [tax, setTax] = useState(String(taxRate));
  const [zeroTax, setZeroTax] = useState(String(zeroTaxRate));
  const [rounding, setRounding] = useState(roundingMode);
  const [curr, setCurr] = useState(currency);

  const [showApiKey, setShowApiKey] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [apiKey, setApiKey] = useState(datilConfig.datilApiKey ?? "");
  const [certPassword, setCertPassword] = useState(datilConfig.datilCertPassword ?? "");
  const [ambiente, setAmbiente] = useState<1 | 2>(datilConfig.datilAmbiente ?? 1);
  const [establecimiento, setEstablecimiento] = useState(datilConfig.datilEstablecimiento ?? "001");
  const [puntoEmision, setPuntoEmision] = useState(datilConfig.datilPuntoEmision ?? "001");
  const [obligado, setObligado] = useState<"SI" | "NO">(datilConfig.datilObligadoContabilidad ?? "NO");

  const isConfigured = !!(datilConfig.datilApiKey && datilConfig.datilCertPassword);

  if (!visible) return null;

  return (
    <section className="mx-auto w-full max-w-3xl space-y-8">
      {/* IVA y moneda */}
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <form
          id={formId}
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            try {
              await onSave({
                commercialName,
                fiscalName,
                taxRate: Number(tax || "0"),
                zeroTaxRate: Number(zeroTax || "0"),
                roundingMode: rounding,
                currency: curr,
              });
              toastManager.add({ type: "success", title: "Guardado", description: "Los ajustes fiscales se actualizaron." });
            } finally {
              setSaving(false);
            }
          }}
        >
          <div className="grid gap-4 md:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="currency">Moneda</Label>
              <SelectField
                id="currency"
                value={curr}
                options={["USD", "EUR", "MXN", "COP", "ARS", "PEN"].map((value) => ({ value, label: value }))}
                onChange={setCurr}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="roundingMode">Redondeo</Label>
              <SelectField
                id="roundingMode"
                value={rounding}
                options={[{ value: "none", label: "Sin redondeo" }, { value: "nearest", label: "Al más cercano" }, { value: "up", label: "Hacia arriba" }, { value: "down", label: "Hacia abajo" }]}
                onChange={(next) => setRounding(next as typeof rounding)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="taxRate">IVA general (%)</Label>
              <Input id="taxRate" type="number" min="0" step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="zeroTaxRate">IVA 0 (%)</Label>
              <Input id="zeroTaxRate" type="number" min="0" step="0.01" value={zeroTax} onChange={(e) => setZeroTax(e.target.value)} />
            </div>
          </div>
        </form>
      </div>

      <div className="border-t" />

      {/* Datil */}
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h3 className="text-base font-semibold">Facturación Electrónica — Datil</h3>
            <p className="text-sm text-muted-foreground">
              Credenciales de Datil para emitir facturas electrónicas desde esta organización.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isConfigured ? (
              <>
                <CheckmarkCircle01Icon className="size-4 text-success-foreground" />
                <span className="text-xs font-medium text-success-foreground">Configurado</span>
              </>
            ) : (
              <>
                <Alert01Icon className="size-4 text-warning-foreground" />
                <span className="text-xs font-medium text-warning-foreground">Sin configurar</span>
              </>
            )}
          </div>
        </div>

        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSavingDatil(true);
            try {
              await onSaveDatil({
                datilApiKey: apiKey || undefined,
                datilCertPassword: certPassword || undefined,
                datilAmbiente: ambiente,
                datilEstablecimiento: establecimiento || undefined,
                datilPuntoEmision: puntoEmision || undefined,
                datilObligadoContabilidad: obligado,
              });
              toastManager.add({ type: "success", title: "Guardado", description: "Configuración de Datil actualizada." });
            } catch (error) {
              toastManager.add({ type: "error", title: "Error", description: error instanceof Error ? error.message : "No se pudo guardar." });
            } finally {
              setSavingDatil(false);
            }
          }}
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="datilApiKey">API Key (X-Key)</Label>
              <div className="relative">
                <Input
                  id="datilApiKey"
                  type={showApiKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Tu API Key de Datil"
                  className="pr-10"
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowApiKey((v) => !v)}
                  tabIndex={-1}
                >
                  {showApiKey ? <ViewOffSlashIcon className="size-4" /> : <ViewIcon className="size-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="datilCertPassword">Contraseña Certificado (X-Password)</Label>
              <div className="relative">
                <Input
                  id="datilCertPassword"
                  type={showPassword ? "text" : "password"}
                  value={certPassword}
                  onChange={(e) => setCertPassword(e.target.value)}
                  placeholder="Contraseña del certificado"
                  className="pr-10"
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowPassword((v) => !v)}
                  tabIndex={-1}
                >
                  {showPassword ? <ViewOffSlashIcon className="size-4" /> : <ViewIcon className="size-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="datilAmbiente">Ambiente</Label>
              <SelectField
                id="datilAmbiente"
                value={ambiente}
                options={[{ value: 1, label: "Sandbox (pruebas)" }, { value: 2, label: "Producción" }]}
                onChange={(next) => setAmbiente(next as 1 | 2)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="datilObligado">Obligado a llevar contabilidad</Label>
              <SelectField
                id="datilObligado"
                value={obligado}
                options={[{ value: "NO", label: "NO" }, { value: "SI", label: "SI" }]}
                onChange={(next) => setObligado(next as "SI" | "NO")}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="datilEstablecimiento">Código Establecimiento</Label>
              <Input
                id="datilEstablecimiento"
                value={establecimiento}
                onChange={(e) => setEstablecimiento(e.target.value)}
                placeholder="001"
                maxLength={3}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="datilPuntoEmision">Punto de Emisión</Label>
              <Input
                id="datilPuntoEmision"
                value={puntoEmision}
                onChange={(e) => setPuntoEmision(e.target.value)}
                placeholder="001"
                maxLength={3}
              />
            </div>
          </div>

          <div className="flex items-center justify-between">
            <a
              href="https://app.datil.com/login?next=/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors"
            >
              Ir al portal de Datil →
            </a>
            <Button type="submit" size="sm" disabled={savingDatil}>
              {savingDatil ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}
