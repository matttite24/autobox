"use client";

import { bankOption } from "@/components/finanzas/bank-option";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select-field";
import { toastManager } from "@/components/ui/toast";
import { MONTHS } from "./reconciliation-view";

export function NewReconciliationDialog({
  orgId,
  onClose,
  onCreated,
}: {
  orgId: Id<"organizations">;
  onClose: () => void;
  onCreated: (id: Id<"bank_reconciliations">) => void;
}) {
  // El estado de cuenta que se concilia suele ser el del mes anterior
  const [initial] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1));
  const [year, setYear] = useState(initial.getFullYear());
  const [month, setMonth] = useState(initial.getMonth() + 1);
  const [bankId, setBankId] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [closing, setClosing] = useState("");
  const [saving, setSaving] = useState(false);

  const banks = useQuery(api.banks.get, { orgId });
  const create = useMutation(api.reconciliations.create);
  const account = (bankId || banks?.[0]?._id) as Id<"banks"> | undefined;
  const from = new Date(year, month - 1, 1).getTime();
  const to = new Date(year, month, 1).getTime() - 1;
  const suggested = useQuery(api.reconciliations.suggestedOpening, account ? { bankId: account, from } : "skip");
  const openingValue = opening ?? suggested?.amount.toFixed(2) ?? "";
  const years = [0, 1, 2].map((n) => new Date().getFullYear() - n);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!account || openingValue === "" || closing === "") return;
    setSaving(true);
    try {
      onCreated(await create({ bankId: account, year, month, from, to, openingBalance: Number(openingValue), closingBalance: Number(closing) }));
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo crear", description: errorMessage(error, "Inténtalo de nuevo.") });
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nueva conciliación</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="contents">
          <DialogPanel className="space-y-4">
            {banks?.length === 0 ? (
              <p className="text-sm text-muted-foreground">Primero crea una cuenta bancaria en Ajustes → Finanzas.</p>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>Cuenta</Label>
                  <SelectField label="Cuenta" className="w-full" value={account ?? ""} options={(banks ?? []).map(bankOption)} onChange={(next) => { setBankId(next); setOpening(null); }} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>Mes</Label>
                    <SelectField label="Mes" className="w-full" value={month} options={MONTHS.map((label, i) => ({ value: i + 1, label }))} onChange={(next) => { setMonth(next); setOpening(null); }} />
                  </div>
                  <div className="space-y-2">
                    <Label>Año</Label>
                    <SelectField label="Año" className="w-full" value={year} options={years.map((y) => ({ value: y, label: String(y) }))} onChange={(next) => { setYear(next); setOpening(null); }} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="opening">Saldo inicial</Label>
                    <Input id="opening" type="number" step="0.01" value={openingValue} onChange={(e) => setOpening(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="closing">Saldo final</Label>
                    <Input id="closing" type="number" step="0.01" value={closing} onChange={(e) => setClosing(e.target.value)} />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">Los saldos son los de tu estado de cuenta.</p>
              </>
            )}
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={saving} disabled={!account || openingValue === "" || closing === ""}>Crear</Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
