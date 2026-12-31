"use client";

import { EXPENSES_TOUR } from "@/lib/tours";
import { bankOption } from "@/components/finanzas/bank-option";
import { formatDay } from "@/lib/format-day";
import { DateField } from "@/components/ui/date-field";
import { useState } from "react";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { EXPENSE_CATEGORIES, EXPENSE_DOCUMENTS, type ExpenseCategory, type ExpenseDocument } from "@convex/lib/expenses";
import { isStaleCash } from "@convex/lib/dates";
import { searchMatcher } from "@convex/lib/searchText";
import { useOrg } from "@/components/providers/org-provider";
import { useDebounce } from "@/hooks/use-debounce";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { useStableQuery } from "@/hooks/use-stable-query";
import { AppHeader } from "@/components/app-header";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { MoneyInput } from "@/components/finanzas/money-input";
import { FilterChips, type ChipOption } from "@/components/list-toolbar";
import PresetCalendar from "@/components/p-calendar-21";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { Drawer, DrawerClose, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SelectField } from "@/components/ui/select-field";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toastManager } from "@/components/ui/toast";
import { BusIcon, CalendarIcon, FuelIcon, HomeIcon, PlusIcon, TagIcon, UtensilsIcon } from "@/components/icons";

const CATEGORY_ICONS = { Vivienda: HomeIcon, "Alimentación": UtensilsIcon, Transporte: BusIcon, Combustible: FuelIcon, Otros: TagIcon };
type Filter = ExpenseCategory | "Todas";
const CATEGORY_OPTIONS: ChipOption<Filter>[] = [
  { value: "Todas", label: "Todas" },
  ...EXPENSE_CATEGORIES.map((category) => ({ value: category, label: category, icon: CATEGORY_ICONS[category] })),
];

const thisMonth = (): DateRange => {
  const to = new Date();
  return { from: new Date(to.getFullYear(), to.getMonth(), 1), to };
};
const today = () => format(new Date(), "yyyy-MM-dd");
/** Hoy conserva la hora; otra fecha queda a mediodía para no cambiar de día. */
const timestampFor = (date: string) => (date === today() ? Date.now() : new Date(`${date}T12:00:00`).getTime());
const CASH = "caja";

/**
 * El cajón está siempre montado para que anime; el formulario vive dentro del panel, que se desmonta al
 * cerrar, así cada gasto empieza vacío.
 */
function ExpenseDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Drawer position="right" open={open} onOpenChange={(next) => !next && onClose()}>
      <DrawerPopup variant="inset">
        <ExpenseForm onClose={onClose} />
      </DrawerPopup>
    </Drawer>
  );
}

function ExpenseForm({ onClose }: { onClose: () => void }) {
  const { orgId } = useOrg();
  const banks = useQuery(api.banks.get, orgId ? { orgId } : "skip");
  const session = useQuery(api.finances.getOpenCashSession, orgId ? { orgId } : "skip");
  const create = useMutation(api.expenses.create);
  const [category, setCategory] = useState<ExpenseCategory>("Alimentación");
  const [documentType, setDocumentType] = useState<ExpenseDocument>("Factura");
  const [documentNumber, setDocumentNumber] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [origin, setOrigin] = useState(CASH);
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);

  const fromCash = origin === CASH;
  const cashBlocked = fromCash && session !== undefined && (!session || isStaleCash(session.openedAt));
  const missing =
    Number(amount || "0") <= 0 || !description.trim() || !date || cashBlocked ||
    (documentType !== "DNA" && !documentNumber.trim()) || (!fromCash && !reference.trim());

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!orgId || saving || missing) return;
    setSaving(true);
    try {
      await create({
        orgId, category, documentType, documentNumber, description, amount: Number(amount), date: timestampFor(date),
        bankId: fromCash ? undefined : (origin as Id<"banks">),
        reference: fromCash ? undefined : reference,
      });
      onClose();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo registrar el gasto", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  const field = (id: string, label: string, control: React.ReactNode) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {control}
    </div>
  );

  return (
    <>
        <DrawerHeader>
          <DrawerTitle>Nuevo gasto</DrawerTitle>
          <DrawerDescription>Sale de la caja diaria o de una cuenta bancaria.</DrawerDescription>
        </DrawerHeader>
        <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
          <DrawerPanel className="grid gap-4">
            {field("category", "Categoría", <SelectField id="category" value={category} options={EXPENSE_CATEGORIES.map((item) => ({ value: item, label: item }))} onChange={(next) => setCategory(next as ExpenseCategory)} />)}
            <div className="grid grid-cols-2 gap-3">
              {field("documentType", "Documento", <SelectField id="documentType" value={documentType} options={EXPENSE_DOCUMENTS.map((item) => ({ value: item, label: item === "DNA" ? "DNA (sin factura)" : item }))} onChange={(next) => setDocumentType(next as ExpenseDocument)} />)}
              {field("documentNumber", documentType === "DNA" ? "Número (opcional)" : "Número", <Input id="documentNumber" value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} />)}
            </div>
            {field("description", "Detalle", <Input id="description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ej: almuerzo del personal" />)}
            <div className="grid grid-cols-2 gap-3">
              {field("amount", "Monto", <MoneyInput id="amount" value={amount} onChange={setAmount} />)}
              {field("date", "Fecha", <DateField id="date" max={today()} value={date} onChange={setDate} />)}
            </div>
            {field("origin", "Se paga con", <SelectField id="origin" value={origin} options={[{ value: CASH, label: "Caja diaria (efectivo)" }, ...(banks ?? []).filter((bank) => bank.status === "Activo").map(bankOption)]} onChange={setOrigin} />)}
            {!fromCash && field("reference", "N° de comprobante del banco", <Input id="reference" value={reference} onChange={(e) => setReference(e.target.value)} />)}
            {cashBlocked && <p className="text-xs text-destructive-foreground">{session ? "La caja es de un día anterior: ciérrala y abre la de hoy." : "La caja diaria debe estar abierta."}</p>}
          </DrawerPanel>
          <DrawerFooter>
            <DrawerClose render={<Button variant="outline" type="button">Cancelar</Button>} />
            <Button type="submit" loading={saving} disabled={missing}>Guardar gasto</Button>
          </DrawerFooter>
        </form>
    </>
  );
}

export default function GastosPage() {
  const { orgId, isManager } = useOrg();
  const [search, setSearch] = useState("");
  const query = useDebounce(search).trim().toLowerCase();
  const [category, setCategory] = useState<Filter>("Todas");
  const [dateRange, setDateRange] = useState<DateRange | undefined>(thisMonth);
  const [creating, setCreating] = useState(false);
  const annul = useMutation(api.finances.annulMovement);
  const from = dateRange?.from ?? new Date();
  const to = dateRange?.to ?? from;
  const expenses = useStableQuery(
    api.expenses.list,
    orgId ? { orgId, from: new Date(from).setHours(0, 0, 0, 0), to: new Date(to).setHours(23, 59, 59, 999) } : "skip",
  );
  useNewShortcut(() => setCreating(true));

  const matches = searchMatcher(query);
  const searched = (expenses ?? []).filter((e) => matches(e.description, e.category, e.documentType, e.documentNumber, e.bankName));
  const rows = category === "Todas" ? searched : searched.filter((e) => e.category === category);
  const total = money.sum(rows.map((e) => e.amount));

  const remove = async (id: Id<"finance_transactions">) => {
    try {
      await annul({ transactionId: id });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo anular", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader tour={EXPENSES_TOUR}
        title="Gastos"
        mobileTitle="Gastos"
        stacked
        search={{ value: search, onChange: setSearch, placeholder: "Buscar gastos..." }}
        filtersActive={!!search.trim() || category !== "Todas"}
        onClearFilters={() => { setSearch(""); setCategory("Todas"); }}
        filters={<FilterChips label="Categoría" caption="Categoría:" value={category} onChange={setCategory} options={CATEGORY_OPTIONS} />}
        view={
          <Button data-tour="gasto-nuevo" size="sm" className="shrink-0" onClick={() => setCreating(true)} aria-label="Nuevo gasto">
            <PlusIcon className="size-4" />
            <span className="hidden sm:inline">Nuevo gasto</span>
          </Button>
        }
      />

      <main data-tour="gasto-lista" className="@container min-h-0 flex-1 overflow-auto p-4 sm:p-6">
        <div className="rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
            <div className="text-sm">
              <span className="text-muted-foreground">Total {category === "Todas" ? "de gastos" : category.toLowerCase()}: </span>
              {expenses === undefined ? <Skeleton className="inline-block h-5 w-20 align-middle" /> : <span className="text-lg font-semibold tabular-nums">{money.format(total)}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{formatDay(from)} - {formatDay(to)}</span>
              <Popover>
                <PopoverTrigger
                  render={
                    <Button variant="outline" size="sm">
                      <CalendarIcon className="size-4" />
                      Filtrar fechas
                    </Button>
                  }
                />
                <PopoverContent className="w-auto p-2">
                  <PresetCalendar selected={dateRange} onSelect={setDateRange} disabled={[{ after: new Date() }]} />
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {expenses === undefined ? (
            <Skeleton className="m-4 h-32 rounded-xl" />
          ) : rows.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted-foreground">{query || category !== "Todas" ? "Ningún gasto coincide con los filtros." : "No hay gastos en este periodo."}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="hidden sm:table-cell">Fecha</TableHead>
                  <TableHead>Gasto</TableHead>
                  <TableHead className="hidden @3xl:table-cell">Documento</TableHead>
                  <TableHead className="hidden @3xl:table-cell">Pagado con</TableHead>
                  <TableHead className="text-right">Monto</TableHead>
                  {isManager && <TableHead className="w-20" />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((expense) => {
                  const Icon = CATEGORY_ICONS[expense.category];
                  return (
                    <TableRow key={expense.id}>
                      <TableCell className="hidden text-muted-foreground tabular-nums sm:table-cell">{formatDay(expense.confirmedAt)}</TableCell>
                      <TableCell className="min-w-40 whitespace-normal break-words leading-snug">
                        <span className="flex items-center gap-2 font-medium">
                          <Icon size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                          {expense.description}
                        </span>
                        <span className="block pl-6 text-xs text-muted-foreground">
                          {expense.category}
                          <span className="@3xl:hidden"> · {formatDay(expense.confirmedAt)} · {expense.documentType} {expense.documentNumber}</span>
                        </span>
                      </TableCell>
                      <TableCell className="hidden whitespace-normal break-words leading-snug @3xl:table-cell">{expense.documentType} {expense.documentNumber}</TableCell>
                      <TableCell className="hidden whitespace-normal break-words leading-snug @3xl:table-cell">
                        {expense.method === "Efectivo" ? "Caja diaria" : `${expense.bankName ?? "Banco"}${expense.reference ? ` · ${expense.reference}` : ""}`}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{money.format(expense.amount)}</TableCell>
                      {isManager && (
                        <TableCell className="text-right">
                          <ConfirmDeleteButton
                            size="xs"
                            label={`Anular el gasto ${expense.description}`}
                            hint="Pulsa de nuevo para anular"
                            armedChildren="Confirmar"
                            onConfirm={() => remove(expense.id)}
                          >
                            Anular
                          </ConfirmDeleteButton>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </div>
      </main>

      <ExpenseDrawer open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
