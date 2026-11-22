"use client";

import { useState, useEffect } from "react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { toastManager } from "@/components/ui/toast";
import { Car01Icon, Motorbike01Icon, TruckIcon, Bus01Icon, Bicycle01Icon, ComputerIcon, PackageIcon } from "hugeicons-react";
import type { AssetConfig } from "@/hooks/use-asset-config";

type Props = {
  visible: boolean;
  formId?: string;
  title: string;
  description: string;
  assetConfig: AssetConfig;
  onSave: (next: AssetConfig) => Promise<void>;
};

export function ActivoSettingsSection({ visible, formId, title, description, assetConfig, onSave }: Props) {
  const [config, setConfig] = useState<AssetConfig>(assetConfig);

  useEffect(() => {
    setConfig(assetConfig);
  }, [assetConfig.assetLabel, assetConfig.assetLabelPlural, assetConfig.assetIcon, assetConfig.identifierLabel]);

  if (!visible) return null;

  return (
    <section className="mx-auto w-full max-w-3xl space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <form
        id={formId}
        className="space-y-6"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await onSave(config);
            toastManager.add({ type: "success", title: "Guardado", description: "La configuración del activo se ha actualizado." });
          } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : "No se pudieron guardar los ajustes.";
            toastManager.add({ type: "error", title: "Error al guardar", description: msg });
          }
        }}
      >
        <div className="space-y-4 rounded-xl border bg-muted/20 p-5">
          <h3 className="text-base font-semibold">Nomenclatura</h3>
          
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="assetLabel">Singular (ej: Vehículo, Moto)</Label>
              <Input
                id="assetLabel"
                value={config.assetLabel}
                onChange={(e) => setConfig({ ...config, assetLabel: e.target.value })}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="assetLabelPlural">Plural (ej: Vehículos, Motos)</Label>
              <Input
                id="assetLabelPlural"
                value={config.assetLabelPlural}
                onChange={(e) => setConfig({ ...config, assetLabelPlural: e.target.value })}
                required
              />
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <Label>Ícono del Activo</Label>
            <div className="flex flex-wrap gap-2">
              {[
                { id: "car", icon: Car01Icon, label: "Automóvil" },
                { id: "motorbike", icon: Motorbike01Icon, label: "Motocicleta" },
                { id: "truck", icon: TruckIcon, label: "Camión" },
                { id: "bus", icon: Bus01Icon, label: "Bus" },
                { id: "bicycle", icon: Bicycle01Icon, label: "Bicicleta" },
                { id: "computer", icon: ComputerIcon, label: "Electrónica" },
                { id: "package", icon: PackageIcon, label: "General" },
              ].map((ic) => {
                const isActive = config.assetIcon === ic.id || (!config.assetIcon && ic.id === "car");
                return (
                  <button
                    key={ic.id}
                    type="button"
                    title={ic.label}
                    onClick={() => setConfig({ ...config, assetIcon: ic.id })}
                    className={`flex flex-col items-center justify-center h-14 min-w-[4rem] px-2 rounded-xl border transition-all ${isActive ? "border-primary bg-primary/10 text-primary ring-2 ring-primary/20" : "border-border hover:bg-muted/50 text-muted-foreground"}`}
                  >
                    <ic.icon className="h-5 w-5 mb-1 shrink-0" />
                    <span className="text-3xs font-medium leading-none">{ic.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <Label htmlFor="identifierLabel">Identificador único (ej: Placa, Matrícula)</Label>
            <Input
              id="identifierLabel"
              value={config.identifierLabel}
              onChange={(e) => setConfig({ ...config, identifierLabel: e.target.value })}
              required
            />
          </div>
        </div>

        <div className="space-y-4 rounded-xl border bg-muted/20 p-5">
          <h3 className="text-base font-semibold">Campos Habilitados</h3>
          <p className="text-sm text-muted-foreground pb-2">Selecciona qué información necesitas registrar para tus activos.</p>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex items-center gap-3 rounded-lg border bg-background p-3 cursor-pointer hover:bg-muted/50 transition-colors">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input text-primary focus:ring-primary"
                checked={config.useIdentifier}
                onChange={(e) => setConfig({ ...config, useIdentifier: e.target.checked })}
              />
              <span className="text-sm font-medium">Identificador principal ({config.identifierLabel})</span>
            </label>
            
            <label className="flex items-center gap-3 rounded-lg border bg-background p-3 cursor-pointer hover:bg-muted/50 transition-colors">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input text-primary focus:ring-primary"
                checked={config.useYear}
                onChange={(e) => setConfig({ ...config, useYear: e.target.checked })}
              />
              <span className="text-sm font-medium">Año de fabricación</span>
            </label>

            <label className="flex items-center gap-3 rounded-lg border bg-background p-3 cursor-pointer hover:bg-muted/50 transition-colors">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input text-primary focus:ring-primary"
                checked={config.useColor}
                onChange={(e) => setConfig({ ...config, useColor: e.target.checked })}
              />
              <span className="text-sm font-medium">Color</span>
            </label>

            <label className="flex items-center gap-3 rounded-lg border bg-background p-3 cursor-pointer hover:bg-muted/50 transition-colors">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input text-primary focus:ring-primary"
                checked={config.useVIN}
                onChange={(e) => setConfig({ ...config, useVIN: e.target.checked })}
              />
              <span className="text-sm font-medium">VIN / Chasis</span>
            </label>

            <label className="flex items-center gap-3 rounded-lg border bg-background p-3 cursor-pointer hover:bg-muted/50 transition-colors">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input text-primary focus:ring-primary"
                checked={config.useSerial}
                onChange={(e) => setConfig({ ...config, useSerial: e.target.checked })}
              />
              <span className="text-sm font-medium">Número de serie</span>
            </label>

            <label className="flex items-center gap-3 rounded-lg border bg-background p-3 cursor-pointer hover:bg-muted/50 transition-colors">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input text-primary focus:ring-primary"
                checked={config.useMileage}
                onChange={(e) => setConfig({ ...config, useMileage: e.target.checked })}
              />
              <span className="text-sm font-medium">Kilometraje / Próximo servicio</span>
            </label>

            <label className="flex items-center gap-3 rounded-lg border bg-background p-3 cursor-pointer hover:bg-muted/50 transition-colors">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input text-primary focus:ring-primary"
                checked={config.useEngineSize}
                onChange={(e) => setConfig({ ...config, useEngineSize: e.target.checked })}
              />
              <span className="text-sm font-medium">Cilindrada (ej: 150cc)</span>
            </label>

            <label className="flex items-center gap-3 rounded-lg border bg-background p-3 cursor-pointer hover:bg-muted/50 transition-colors">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input text-primary focus:ring-primary"
                checked={config.useTireSize}
                onChange={(e) => setConfig({ ...config, useTireSize: e.target.checked })}
              />
              <span className="text-sm font-medium">Talla neumático</span>
            </label>
          </div>
        </div>
      </form>
    </section>
  );
}
