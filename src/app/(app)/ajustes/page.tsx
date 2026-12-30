"use client";

import { SETTINGS_TOUR } from "@/lib/tours";
import { Suspense } from "react";
import { CountelsegSettings } from "@/components/facturacion/countelseg-settings";
import { useSearchParams } from "next/navigation";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { AppHeader } from "@/components/app-header";
import { SettingsNav } from "@/components/ajustes/settings-nav";
import { GeneralSettingsSection } from "@/components/ajustes/general-settings-section";
import { FiscalSettingsSection } from "@/components/ajustes/fiscal-settings-section";
import { InventarioSettingsSection } from "@/components/ajustes/inventario-settings-section";
import { FinanzasSettingsSection } from "@/components/ajustes/finanzas-settings-section";
import { EquipoSettingsSection } from "@/components/ajustes/equipo-settings-section";
import { PerfilSettingsSection } from "@/components/ajustes/perfil-settings-section";
import { ClaudeSettingsSection } from "@/components/ajustes/claude-settings-section";
import { BitacoraSettingsSection } from "@/components/ajustes/bitacora-settings-section";
import { ActivoSettingsSection } from "@/components/ajustes/activo-settings-section";
import { ImpresionSettingsSection } from "@/components/ajustes/impresion-settings-section";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SaveIcon } from "@/components/icons";
import { useAssetConfig } from "@/hooks/use-asset-config";

function AjustesPage() {
  const { orgId, role } = useOrg();
  const searchParams = useSearchParams();
  const assetConfig = useAssetConfig();
  const org = useQuery(api.organizations.current, orgId ? { orgId } : "skip");
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const banks = useQuery(api.banks.get, orgId ? { orgId } : "skip");
  const paymentNetworks = useQuery(api.payment_networks.get, orgId ? { orgId } : "skip");
  const saveOrg = useMutation(api.organizations.updateCurrent);
  const saveSettings = useMutation(api.organizations.upsertSettings);

  const section = searchParams.get("section") ?? "general";
  // Los formularios copian lo guardado al montarse: antes de tenerlo mostrarían (y guardarían) los valores por defecto
  const ready = !!orgId && org !== undefined && settings !== undefined && banks !== undefined && paymentNetworks !== undefined;
  const isManager = role === "owner" || role === "admin";
  const managed = ["general", "facturacion", "inventario", "activo", "finanzas"].includes(section);
  const editable = ready && isManager;

  const activeFormId =
    section === "general"
      ? "ajustes-general-form"
      : section === "facturacion"
        ? "ajustes-facturacion-form"
        : section === "inventario"
          ? "ajustes-inventario-form"
          : section === "activo"
            ? "ajustes-activo-form"
            : null;

  const bank = settings ?? {
    commercialName: org?.name || "Taller Principal",
    fiscalName: "",
    taxRate: 15,
    zeroTaxRate: 0,
    roundingMode: "nearest" as const,
    currency: "USD",
    enabledPaymentMethods: ["Efectivo", "Tarjeta", "Transferencia"] as const,
    profitPlans: [
      { id: "base-1", name: "Base", percentage: 20, rounding: "nearest" as const },
      { id: "premium-1", name: "Premium", percentage: 35, rounding: "nearest" as const },
      { id: "pro-1", name: "Pro", percentage: 50, rounding: "nearest" as const },
    ],
    defaultProfitPlanId: "base-1",
    templates: [],
  };
  const fiscalName = bank.fiscalName ?? "";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AppHeader tour={SETTINGS_TOUR} title="Ajustes" mobileTitle="Ajustes" stacked>
        {activeFormId && editable ? (
          <Button type="submit" form={activeFormId} size="sm" className="shrink-0 gap-2">
            <SaveIcon className="size-4" />
            <span className="hidden sm:inline">Guardar</span>
          </Button>
        ) : null}
      </AppHeader>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <SettingsNav section={section} />
      <div data-tour="ajustes-contenido" className="flex min-w-0 flex-1 flex-col gap-6 overflow-auto p-4 sm:p-6">
        {managed && !ready && <Skeleton className="mx-auto h-64 w-full max-w-3xl rounded-xl" />}
        {managed && ready && !isManager && (
          <p className="mx-auto w-full max-w-3xl py-10 text-center text-sm text-muted-foreground">Solo el propietario o un administrador puede cambiar estos ajustes.</p>
        )}
        {editable && (
        <div key={orgId} className="contents">
        <GeneralSettingsSection
          visible={section === "general"}
          formId="ajustes-general-form"
          title="General"
          description="Datos base de la organización y nombres visibles en la app."
          orgName={org?.name || "Taller Principal"}
          commercialName={bank.commercialName}
          fiscalName={fiscalName}
          ruc={settings?.ruc}
          address={settings?.address}
          contact={settings?.contact}
          website={settings?.website}
          legalRepresentative={settings?.legalRepresentative}
          onSave={async (name, data) => {
            if (!org || !orgId) return;
            await saveOrg({ name, orgId });
            await saveSettings({
              orgId,
              commercialName: data.commercialName,
              fiscalName: data.fiscalName,
              ruc: data.ruc,
              address: data.address,
              contact: data.contact,
              website: data.website,
              legalRepresentative: data.legalRepresentative,
              taxRate: bank.taxRate,
              zeroTaxRate: bank.zeroTaxRate,
              roundingMode: bank.roundingMode,
              currency: bank.currency,
              enabledPaymentMethods: bank.enabledPaymentMethods,
              profitPlans: bank.profitPlans,
              defaultProfitPlanId: bank.defaultProfitPlanId,
            });
          }}
        />
        <FiscalSettingsSection
          visible={section === "facturacion"}
          formId="ajustes-facturacion-form"
          title="Facturación"
          description="IVA del taller y facturación electrónica."
          commercialName={bank.commercialName}
          fiscalName={fiscalName}
          taxRate={bank.taxRate}
          zeroTaxRate={bank.zeroTaxRate}
          billing={orgId ? <CountelsegSettings orgId={orgId} /> : null}
          onSave={async (next) => {
            if (!orgId) return;
            await saveSettings({
              orgId,
              commercialName: next.commercialName,
              fiscalName: next.fiscalName,
              ruc: settings?.ruc,
              address: settings?.address,
              contact: settings?.contact,
              website: settings?.website,
              legalRepresentative: settings?.legalRepresentative,
              taxRate: next.taxRate,
              zeroTaxRate: next.zeroTaxRate,
              roundingMode: bank.roundingMode,
              currency: bank.currency,
              enabledPaymentMethods: bank.enabledPaymentMethods,
              profitPlans: bank.profitPlans,
              defaultProfitPlanId: bank.defaultProfitPlanId,
            });
          }}
        />
        <ActivoSettingsSection
          visible={section === "activo"}
          formId="ajustes-activo-form"
          title="Configuración del Activo"
          description="Personaliza cómo llamas a los activos y qué datos registras."
          assetConfig={assetConfig}
          onSave={async (config) => {
            if (!orgId) return;
            await saveSettings({
              orgId,
              commercialName: bank.commercialName,
              fiscalName,
              ruc: settings?.ruc,
              address: settings?.address,
              contact: settings?.contact,
              website: settings?.website,
              legalRepresentative: settings?.legalRepresentative,
              taxRate: bank.taxRate,
              zeroTaxRate: bank.zeroTaxRate,
              roundingMode: bank.roundingMode,
              currency: bank.currency,
              enabledPaymentMethods: bank.enabledPaymentMethods,
              profitPlans: bank.profitPlans,
              defaultProfitPlanId: bank.defaultProfitPlanId,
              allowNegativeStock: settings?.allowNegativeStock,
              assetConfig: {
                assetLabel: config.assetLabel,
                assetLabelPlural: config.assetLabelPlural,
                assetIcon: config.assetIcon,
                identifierLabel: config.identifierLabel,
                useIdentifier: config.useIdentifier,
                useYear: config.useYear,
                useColor: config.useColor,
                useVIN: config.useVIN,
                useSerial: config.useSerial,
                useMileage: config.useMileage,
                useEngineSize: config.useEngineSize,
                useTireSize: config.useTireSize,
              },
            });
          }}
        />
        <InventarioSettingsSection
          visible={section === "inventario"}
          formId="ajustes-inventario-form"
          title="Inventario"
          description="Define los planes de rentabilidad que luego se aplican a los productos."
          profitPlans={bank.profitPlans}
          defaultProfitPlanId={bank.defaultProfitPlanId}
          allowNegativeStock={settings?.allowNegativeStock ?? false}
          onSave={async (next) => {
            if (!orgId) return;
            await saveSettings({
              orgId,
              commercialName: bank.commercialName,
              fiscalName,
              ruc: settings?.ruc,
              address: settings?.address,
              contact: settings?.contact,
              website: settings?.website,
              legalRepresentative: settings?.legalRepresentative,
              taxRate: bank.taxRate,
              zeroTaxRate: bank.zeroTaxRate,
              roundingMode: bank.roundingMode,
              currency: bank.currency,
              enabledPaymentMethods: bank.enabledPaymentMethods,
              ...next,
            });
          }}
        />
        <FinanzasSettingsSection
          visible={section === "finanzas"}
          orgId={orgId}
          title="Finanzas"
          description="Medios de pago, redes de cobro y cuentas bancarias."
          enabledPaymentMethods={bank.enabledPaymentMethods}
          banks={banks ?? []}
          paymentNetworks={paymentNetworks ?? []}
          onSavePaymentMethods={async (methods) => {
            if (!orgId) return;
            await saveSettings({
              orgId,
              commercialName: bank.commercialName,
              fiscalName,
              ruc: settings?.ruc,
              address: settings?.address,
              contact: settings?.contact,
              website: settings?.website,
              legalRepresentative: settings?.legalRepresentative,
              taxRate: bank.taxRate,
              zeroTaxRate: bank.zeroTaxRate,
              roundingMode: bank.roundingMode,
              currency: bank.currency,
              enabledPaymentMethods: methods,
              profitPlans: bank.profitPlans,
              defaultProfitPlanId: bank.defaultProfitPlanId,
            });
          }}
        />
        </div>
        )}
        <ImpresionSettingsSection visible={section === "impresion"} />
        <EquipoSettingsSection visible={section === "equipo"} />
        <ClaudeSettingsSection visible={section === "claude"} />
        <BitacoraSettingsSection visible={section === "bitacora"} />
        <PerfilSettingsSection visible={section === "perfil"} />
      </div>
      </div>
    </div>
  );
}

export default function AjustesPageWrapper() {
  return (
    <Suspense>
      <AjustesPage />
    </Suspense>
  );
}
