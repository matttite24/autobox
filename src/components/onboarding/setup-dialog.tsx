"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  BankIcon, Bicycle01Icon, Call02Icon, Car01Icon, CheckmarkCircle02Icon, CircleIcon, ComputerIcon, CreditCardIcon,
  IdentificationIcon, Location01Icon, Money03Icon, Motorbike01Icon, PercentIcon, Store01Icon, TruckIcon,
} from "hugeicons-react";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { useOrg } from "@/components/providers/org-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const STEPS = ["Datos del taller", "¿Qué atiendes?", "Cobros", "Cuenta bancaria"];
const ASSETS = [
  { id: "car", label: "Autos", icon: Car01Icon },
  { id: "motorbike", label: "Motos", icon: Motorbike01Icon },
  { id: "truck", label: "Camiones", icon: TruckIcon },
  { id: "bicycle", label: "Bicicletas", icon: Bicycle01Icon },
  { id: "computer", label: "Electrónica", icon: ComputerIcon },
] as const;
const METHODS = [
  { id: "Efectivo", icon: Money03Icon },
  { id: "Transferencia", icon: BankIcon },
  { id: "Tarjeta", icon: CreditCardIcon },
] as const;

const choice = (active: boolean) =>
  cn(
    "rounded-lg border text-sm font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/24",
    active ? "border-foreground bg-muted" : "text-muted-foreground hover:bg-muted/50",
  );

function Field({ id, label, icon: Icon, ...props }: { id: string; label: string; icon: React.ElementType } & React.ComponentProps<typeof Input>) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <InputGroup>
        <Input id={id} {...props} />
        <InputGroupAddon>
          <Icon aria-hidden="true" />
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}

function SetupForm({ orgId, orgName }: { orgId: Id<"organizations">; orgName: string }) {
  const complete = useMutation(api.setup.complete);
  const [step, setStep] = useState(0);
  const [data, setData] = useState({ commercialName: orgName, ruc: "", contact: "", address: "", taxRate: "15", bankName: "", accountNumber: "" });
  const [asset, setAsset] = useState<(typeof ASSETS)[number]["id"]>("car");
  const [methods, setMethods] = useState<(typeof METHODS)[number]["id"][]>(METHODS.map((m) => m.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const bind = (key: keyof typeof data) => ({
    value: data[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setData({ ...data, [key]: e.target.value }),
  });
  const last = step === STEPS.length - 1;

  const save = async (args: Omit<Parameters<typeof complete>[0], "orgId">) => {
    setSaving(true);
    setError("");
    try {
      await complete({ orgId, ...args });
    } catch (err) {
      setError(errorMessage(err, "No se pudo guardar. Inténtalo de nuevo."));
      setSaving(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!last) return setStep(step + 1);
    const { bankName, accountNumber, taxRate, ...workshop } = data;
    save({
      ...workshop,
      asset,
      taxRate: Number(taxRate),
      paymentMethods: methods,
      bank: bankName.trim() ? { bankName, accountNumber } : undefined,
    });
  };

  return (
    <form onSubmit={submit} className="contents">
      <DialogHeader>
        <div className="flex gap-1.5" role="img" aria-label={`Paso ${step + 1} de ${STEPS.length}`}>
          {STEPS.map((title, i) => (
            <span key={title} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-foreground" : "bg-muted")} />
          ))}
        </div>
        <DialogTitle>{STEPS[step]}</DialogTitle>
      </DialogHeader>

      <DialogPanel>
        <div className="min-h-64 space-y-4">
          {error && (
            <Alert variant="error">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {step === 0 && (
            <>
              <Field id="setup-name" label="Nombre comercial" icon={Store01Icon} {...bind("commercialName")} required />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="setup-ruc" label="RUC" icon={IdentificationIcon} inputMode="numeric" {...bind("ruc")} />
                <Field id="setup-contact" label="Teléfono" icon={Call02Icon} type="tel" {...bind("contact")} />
              </div>
              <Field id="setup-address" label="Dirección" icon={Location01Icon} {...bind("address")} />
            </>
          )}

          {step === 1 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {ASSETS.map(({ id, label, icon: Icon }) => (
                <button key={id} type="button" aria-pressed={asset === id} onClick={() => setAsset(id)} className={cn(choice(asset === id), "flex flex-col items-center gap-2 px-3 py-4")}>
                  <Icon className="size-6" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          )}

          {step === 2 && (
            <>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Formas de pago</legend>
                <div className="space-y-2">
                  {METHODS.map(({ id, icon: Icon }) => {
                    const active = methods.includes(id);
                    return (
                      <button key={id} type="button" aria-pressed={active} onClick={() => setMethods(active ? methods.filter((m) => m !== id) : [...methods, id])} className={cn(choice(active), "flex w-full items-center gap-3 px-3 py-2.5 text-left")}>
                        <Icon className="size-4.5" aria-hidden="true" />
                        <span className="flex-1">{id}</span>
                        {active ? <CheckmarkCircle02Icon className="size-4.5" aria-hidden="true" /> : <CircleIcon className="size-4.5" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <Field id="setup-tax" label="IVA (%)" icon={PercentIcon} type="number" min={0} max={100} step="any" {...bind("taxRate")} required />
            </>
          )}

          {step === 3 && (
            <>
              <Field id="setup-bank" label="Banco" icon={BankIcon} placeholder="Ej: Pichincha" {...bind("bankName")} required={data.accountNumber.trim() !== ""} autoFocus />
              <Field id="setup-account" label="Número de cuenta" icon={CreditCardIcon} inputMode="numeric" {...bind("accountNumber")} />
              <p className="text-xs text-muted-foreground">Opcional. Puedes agregar más en Ajustes.</p>
            </>
          )}
        </div>
      </DialogPanel>

      <DialogFooter>
        <Button type="button" variant="ghost" className="sm:me-auto" disabled={saving} onClick={() => save({})}>
          Omitir
        </Button>
        {step > 0 && (
          <Button type="button" variant="outline" disabled={saving} onClick={() => setStep(step - 1)}>
            Atrás
          </Button>
        )}
        <Button type="submit" loading={saving} disabled={last && methods.length === 0}>
          {last ? "Empezar" : "Siguiente"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Configuración inicial del taller: se abre al propietario hasta que la completa u omite. */
export function SetupDialog() {
  const { orgId, orgs } = useOrg();
  const needed = useQuery(api.setup.needed, orgId ? { orgId } : "skip");
  const org = orgs.find((o) => o._id === orgId);
  if (!orgId || !org) return null;

  return (
    <Dialog open={needed === true} disablePointerDismissal>
      <DialogPopup showCloseButton={false}>
        <SetupForm key={orgId} orgId={orgId} orgName={org.name} />
      </DialogPopup>
    </Dialog>
  );
}
