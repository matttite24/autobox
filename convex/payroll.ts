import { peopleByRole, peopleCount } from "./lib/peopleIndex";
import { logActivity } from "./lib/activity";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { Id, type Doc } from "./_generated/dataModel";
import { requireManager, requireManagerDoc } from "./access";
import * as money from "./lib/money";
import { internal } from "./_generated/api";
import { hasRole } from "./lib/roles";
import { assertCashAvailable, assertCashCurrent } from "./lib/cash";

const PAYROLL_ONLY = "La nómina es solo para el propietario y los administradores.";

const MONTHS = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

const roundMoney = money.round;

/** Ecuador está en UTC−5 todo el año y el servidor en UTC: el mes termina a las 05:00 UTC del día 1 siguiente. */
function periodEnd(year: number, month: number) {
  return Date.UTC(year, month, 1, 5) - 1;
}

async function getOpenSessionId(ctx: MutationCtx, orgId: Id<"organizations">) {
  const session = await ctx.db
    .query("cash_sessions")
    .withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "open"))
    .first();
  return session?._id ?? null;
}

async function adjustBankBalance(ctx: MutationCtx, bankId: Id<"banks">, delta: number) {
  const bank = await ctx.db.get(bankId);
  if (!bank) throw new ConvexError("La cuenta bancaria no existe.");
  await ctx.db.patch(bankId, {
    currentBalance: money.add(bank.currentBalance ?? bank.initialBalance ?? 0, delta),
    updatedAt: Date.now(),
  });
}

async function recalcRun(ctx: MutationCtx, runId: Id<"payroll_runs">) {
  const payments = await ctx.db.query("payroll_payments").withIndex("by_runId", (q) => q.eq("runId", runId)).collect();
  await ctx.db.patch(runId, {
    totalSalary: money.sum(payments.map((payment) => payment.salaryAmount)),
    totalIncome: money.sum(payments.map((payment) => payment.incomeAmount)),
    totalManualDeductions: money.sum(payments.map((payment) => payment.manualDeductionAmount)),
    totalAdvances: money.sum(payments.map((payment) => payment.advanceAmount)),
    totalNet: money.sum(payments.map((payment) => payment.netAmount)),
    updatedAt: Date.now(),
  });
}

export async function recalcPayment(ctx: MutationCtx, paymentId: Id<"payroll_payments">) {
  const payment = await ctx.db.get(paymentId);
  if (!payment) throw new ConvexError("Pago no encontrado.");
  const advanceLinks = await ctx.db
    .query("payroll_payment_advances")
    .withIndex("by_paymentId", (q) => q.eq("paymentId", paymentId))
    .collect();
  const adjustments = await ctx.db.query("payroll_adjustments").withIndex("by_paymentId", (q) => q.eq("paymentId", paymentId)).collect();
  const incomeAmount = money.sum(adjustments.filter((a) => a.kind === "Ingreso").map((a) => a.amount));
  const manualDeductionAmount = money.sum(adjustments.filter((a) => a.kind === "Descuento").map((a) => a.amount));
  const advanceAmount = money.sum(advanceLinks.map((link) => link.amount));
  const netAmount = money.sub(money.add(payment.salaryAmount, incomeAmount), money.add(manualDeductionAmount, advanceAmount));
  await ctx.db.patch(paymentId, {
    incomeAmount,
    manualDeductionAmount,
    advanceAmount,
    netAmount,
    updatedAt: Date.now(),
  });
  await recalcRun(ctx, payment.runId);
}

/** Carga en el pago los anticipos pendientes hasta el fin del período que no estén ya en otro lote. */
async function loadPendingAdvances(
  ctx: MutationCtx,
  run: Pick<Doc<"payroll_runs">, "_id" | "orgId" | "periodYear" | "periodMonth">,
  paymentId: Id<"payroll_payments">,
  workerId: Id<"clients">,
) {
  const advances = await ctx.db.query("salary_advances").withIndex("by_workerId", (q) => q.eq("workerId", workerId)).collect();
  const end = periodEnd(run.periodYear, run.periodMonth);
  for (const advance of advances.filter((a) => a.status === "Pendiente" && a.requestedAt <= end)) {
    const loaded = await ctx.db.query("payroll_payment_advances").withIndex("by_advanceId", (q) => q.eq("advanceId", advance._id)).first();
    if (loaded) continue;
    const now = Date.now();
    await ctx.db.insert("payroll_payment_advances", {
      orgId: run.orgId, runId: run._id, paymentId, workerId, advanceId: advance._id,
      amount: roundMoney(advance.amount), createdAt: now, updatedAt: now,
    });
  }
  await recalcPayment(ctx, paymentId);
}

/** Un anticipo nuevo entra solo en el borrador más antiguo que lo cubra. */
export async function loadAdvanceIntoDraft(ctx: MutationCtx, orgId: Id<"organizations">, workerId: Id<"clients">) {
  const drafts = await ctx.db.query("payroll_runs").withIndex("by_org_and_status", (q) => q.eq("orgId", orgId).eq("status", "Borrador")).collect();
  drafts.sort((a, b) => a.periodYear - b.periodYear || a.periodMonth - b.periodMonth);
  for (const run of drafts) {
    const payment = await ctx.db.query("payroll_payments").withIndex("by_runId_and_workerId", (q) => q.eq("runId", run._id).eq("workerId", workerId)).first();
    if (payment) await loadPendingAdvances(ctx, run, payment._id, workerId);
  }
}

async function createPaymentForWorker(
  ctx: MutationCtx,
  run: Pick<Doc<"payroll_runs">, "_id" | "orgId" | "periodYear" | "periodMonth">,
  workerId: Id<"clients">,
) {
  const worker = await ctx.db.get(workerId);
  if (!worker || worker.orgId !== run.orgId || !hasRole(worker, "Trabajador") || worker.employmentStatus !== "Activo") {
    throw new ConvexError("Solo trabajadores activos pueden agregarse a nómina.");
  }
  const existing = await ctx.db
    .query("payroll_payments")
    .withIndex("by_runId_and_workerId", (q) => q.eq("runId", run._id).eq("workerId", workerId))
    .first();
  if (existing) throw new ConvexError("El trabajador ya está en este lote.");
  const now = Date.now();
  const salaryAmount = roundMoney(worker.baseSalary ?? 0);
  const paymentId = await ctx.db.insert("payroll_payments", {
    orgId: run.orgId,
    runId: run._id,
    workerId,
    workerName: worker.name,
    salaryAmount,
    incomeAmount: 0,
    manualDeductionAmount: 0,
    advanceAmount: 0,
    netAmount: roundMoney(salaryAmount),
    status: "Borrador",
    createdAt: now,
    updatedAt: now,
  });
  await loadPendingAdvances(ctx, run, paymentId, workerId);
  return paymentId;
}

export const listRuns = query({
  args: { orgId: v.id("organizations"), year: v.optional(v.number()), status: v.optional(v.union(v.literal("Borrador"), v.literal("Confirmado"), v.literal("Pagado"), v.literal("Anulado"))) },
  handler: async (ctx, args) => {
    await requireManager(ctx, args.orgId, PAYROLL_ONLY);
    let runs = [];
    if (args.year) {
      runs = await ctx.db.query("payroll_runs")
        .withIndex("by_org_and_periodYear_and_periodMonth", (q) => q.eq("orgId", args.orgId).eq("periodYear", args.year!))
        .order("desc")
        .collect();
    } else {
      runs = await ctx.db.query("payroll_runs")
        .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
        .order("desc")
        .collect();
    }
    if (args.status) runs = runs.filter((run) => run.status === args.status);
    return runs;
  },
});

export const getRunDetails = query({
  args: { runId: v.id("payroll_runs") },
  handler: async (ctx, args) => {
    // El lote puede haberse borrado mientras la pantalla lo tenía abierto
    if (!(await ctx.db.get(args.runId))) return null;
    const { doc: run } = await requireManagerDoc(ctx, "payroll_runs", args.runId, PAYROLL_ONLY);
    const [payments, adjustments, advances, banks] = await Promise.all([
      ctx.db.query("payroll_payments").withIndex("by_runId", (q) => q.eq("runId", args.runId)).collect(),
      ctx.db.query("payroll_adjustments").withIndex("by_runId", (q) => q.eq("runId", args.runId)).collect(),
      ctx.db.query("salary_advances").withIndex("by_org", (q) => q.eq("orgId", run.orgId)).collect(),
      ctx.db.query("banks").withIndex("by_org", (q) => q.eq("orgId", run.orgId)).collect(),
    ]);
    const advanceLinks = await ctx.db.query("payroll_payment_advances").withIndex("by_runId", (q) => q.eq("runId", args.runId)).collect();
    const advanceTxIds = advances.map((advance) => advance.financeTransactionId);
    const txs = await Promise.all(advanceTxIds.map((id) => ctx.db.get(id)));
    const txById = new Map(txs.filter(Boolean).map((tx) => [String(tx!._id), tx!] as const));
    const periodEndTs = periodEnd(run.periodYear, run.periodMonth);
    return {
      run,
      payments: payments
        .map((payment) => ({
          ...payment,
          adjustments: adjustments.filter((a) => String(a.paymentId) === String(payment._id)),
          advances: advances
            .filter((a) => a.workerId === payment.workerId && a.status !== "Anulado")
            .map((advance) => ({
              ...advance,
              selected: advanceLinks.some((link) => link.paymentId === payment._id && link.advanceId === advance._id),
              transaction: txById.get(String(advance.financeTransactionId)) ?? null,
            }))
            // Lo cargado en este pago, más lo pendiente hasta el fin del período. Lo usado en otro mes no se ofrece.
            .filter((a) => a.selected || (run.status === "Borrador" && a.status === "Pendiente" && a.requestedAt <= periodEndTs)),
        }))
        .sort((a, b) => a.status.localeCompare(b.status) || a.workerName.localeCompare(b.workerName)),
      banks,
    };
  },
});

const logPayroll = (ctx: MutationCtx, run: Pick<Doc<"payroll_runs">, "_id" | "orgId" | "name">, text: string) =>
  logActivity(ctx, { orgId: run.orgId, area: "nomina", refId: String(run._id), label: run.name, text });

export const createRun = mutation({
  args: { orgId: v.id("organizations"), periodYear: v.number(), periodMonth: v.number() },
  handler: async (ctx, args) => {
    await requireManager(ctx, args.orgId, PAYROLL_ONLY);
    if (!Number.isInteger(args.periodMonth) || args.periodMonth < 1 || args.periodMonth > 12 || !Number.isInteger(args.periodYear)) {
      throw new ConvexError("Período no válido.");
    }
    const existing = await ctx.db
      .query("payroll_runs")
      .withIndex("by_org_and_periodYear_and_periodMonth", (q) => q.eq("orgId", args.orgId).eq("periodYear", args.periodYear).eq("periodMonth", args.periodMonth))
      .collect();
    if (existing.some((run) => run.status !== "Anulado")) throw new ConvexError("Ya existe una nómina para este período.");
    const people = (await peopleCount(ctx, args.orgId))?.ready
      ? (await peopleByRole(ctx, args.orgId, "Trabajador", { take: 1000 })).reverse()
      : await ctx.db.query("clients").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).collect();
    const workers = people.filter(
      (client) => hasRole(client, "Trabajador") && client.employmentStatus === "Activo",
    );
    if (!workers.length) throw new ConvexError("No hay trabajadores activos. Márcalos como activos en Personas.");
    const now = Date.now();
    const runId = await ctx.db.insert("payroll_runs", {
      orgId: args.orgId,
      periodYear: args.periodYear,
      periodMonth: args.periodMonth,
      name: `Nómina ${MONTHS[args.periodMonth - 1]} ${args.periodYear}`,
      status: "Borrador",
      totalSalary: 0,
      totalIncome: 0,
      totalManualDeductions: 0,
      totalAdvances: 0,
      totalNet: 0,
      createdAt: now,
      updatedAt: now,
    });
    const run = { _id: runId, orgId: args.orgId, periodYear: args.periodYear, periodMonth: args.periodMonth };
    for (const worker of workers) {
      await createPaymentForWorker(ctx, run, worker._id);
    }
    await recalcRun(ctx, runId);
    await logPayroll(ctx, { _id: runId, orgId: args.orgId, name: `Nómina ${MONTHS[args.periodMonth - 1]} ${args.periodYear}` }, `Lote creado con ${workers.length} trabajador(es)`);
    return runId;
  },
});

export const addWorker = mutation({
  args: { runId: v.id("payroll_runs"), workerId: v.id("clients") },
  handler: async (ctx, args) => {
    const { doc: run } = await requireManagerDoc(ctx, "payroll_runs", args.runId, PAYROLL_ONLY);
    if (!run) throw new ConvexError("Lote no encontrado.");
    if (run.status !== "Borrador") throw new ConvexError("Solo se puede agregar trabajadores en borrador.");
    const id = await createPaymentForWorker(ctx, run, args.workerId);
    await recalcRun(ctx, run._id);
    await logPayroll(ctx, run, `Se agregó a ${(await ctx.db.get(args.workerId))?.name ?? "un trabajador"}`);
    return id;
  },
});

export const toggleAdvanceSelection = mutation({
  args: {
    paymentId: v.id("payroll_payments"),
    advanceId: v.id("salary_advances"),
    selected: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { doc: payment } = await requireManagerDoc(ctx, "payroll_payments", args.paymentId, PAYROLL_ONLY);
    if (!payment) throw new ConvexError("Pago no encontrado.");
    const run = await ctx.db.get(payment.runId);
    if (!run || run.status !== "Borrador") throw new ConvexError("Solo se puede editar en borrador.");
    const advance = await ctx.db.get(args.advanceId);
    if (!advance || String(advance.orgId) !== String(payment.orgId) || String(advance.workerId) !== String(payment.workerId)) {
      throw new ConvexError("Anticipo no válido para este trabajador.");
    }
    if (advance.status === "Anulado") throw new ConvexError("El anticipo está anulado.");
    if (args.selected && advance.status !== "Pendiente") throw new ConvexError("Solo se pueden cargar anticipos pendientes.");
    const existing = await ctx.db
      .query("payroll_payment_advances")
      .withIndex("by_paymentId_and_advanceId", (q) => q.eq("paymentId", payment._id).eq("advanceId", advance._id))
      .first();
    if (args.selected) {
      if (existing) return existing._id;
      const id = await ctx.db.insert("payroll_payment_advances", {
        orgId: payment.orgId,
        runId: run._id,
        paymentId: payment._id,
        workerId: payment.workerId,
        advanceId: advance._id,
        amount: roundMoney(advance.amount),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      await recalcPayment(ctx, payment._id);
      return id;
    }
    if (existing) await ctx.db.delete(existing._id);
    await recalcPayment(ctx, payment._id);
    return existing?._id ?? null;
  },
});

export const removePayment = mutation({
  args: { paymentId: v.id("payroll_payments") },
  handler: async (ctx, args) => {
    const { doc: payment } = await requireManagerDoc(ctx, "payroll_payments", args.paymentId, PAYROLL_ONLY);
    if (!payment) throw new ConvexError("Pago no encontrado.");
    const run = await ctx.db.get(payment.runId);
    if (!run || run.status !== "Borrador") throw new ConvexError("Solo se puede quitar trabajadores en borrador.");
    const adjustments = await ctx.db.query("payroll_adjustments").withIndex("by_paymentId", (q) => q.eq("paymentId", payment._id)).collect();
    for (const adjustment of adjustments) await ctx.db.delete(adjustment._id);
    const links = await ctx.db.query("payroll_payment_advances").withIndex("by_paymentId", (q) => q.eq("paymentId", payment._id)).collect();
    for (const link of links) await ctx.db.delete(link._id);
    await ctx.db.delete(payment._id);
    await recalcRun(ctx, run._id);
    await logPayroll(ctx, run, `Se quitó a ${payment.workerName}`);
  },
});

export const updatePayment = mutation({
  args: { paymentId: v.id("payroll_payments"), salaryAmount: v.number(), notes: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { doc: payment } = await requireManagerDoc(ctx, "payroll_payments", args.paymentId, PAYROLL_ONLY);
    if (!payment) throw new ConvexError("Pago no encontrado.");
    const run = await ctx.db.get(payment.runId);
    if (!run || run.status !== "Borrador") throw new ConvexError("Solo se puede editar en borrador.");
    if (!(args.salaryAmount >= 0)) throw new ConvexError("El sueldo no puede ser negativo.");
    await ctx.db.patch(payment._id, { salaryAmount: roundMoney(args.salaryAmount), notes: args.notes, updatedAt: Date.now() });
    await recalcPayment(ctx, payment._id);
    if (roundMoney(args.salaryAmount) !== payment.salaryAmount) await logPayroll(ctx, run, `Sueldo de ${payment.workerName}: ${money.format(payment.salaryAmount)} → ${money.format(args.salaryAmount)}`);
  },
});

export const addAdjustment = mutation({
  args: { paymentId: v.id("payroll_payments"), kind: v.union(v.literal("Ingreso"), v.literal("Descuento")), concept: v.string(), amount: v.number(), notes: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (args.amount <= 0) throw new ConvexError("El monto debe ser mayor a cero.");
    const { doc: payment } = await requireManagerDoc(ctx, "payroll_payments", args.paymentId, PAYROLL_ONLY);
    if (!payment) throw new ConvexError("Pago no encontrado.");
    const run = await ctx.db.get(payment.runId);
    if (!run || run.status !== "Borrador") throw new ConvexError("Solo se puede editar en borrador.");
    await ctx.db.insert("payroll_adjustments", {
      orgId: payment.orgId,
      runId: payment.runId,
      paymentId: payment._id,
      kind: args.kind,
      concept: args.concept.trim(),
      amount: roundMoney(args.amount),
      notes: args.notes?.trim() || undefined,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await recalcPayment(ctx, payment._id);
    await logPayroll(ctx, run, `${args.kind} de ${money.format(args.amount)} a ${payment.workerName}: ${args.concept.trim()}`);
  },
});

export const deleteAdjustment = mutation({
  args: { adjustmentId: v.id("payroll_adjustments") },
  handler: async (ctx, args) => {
    const { doc: adjustment } = await requireManagerDoc(ctx, "payroll_adjustments", args.adjustmentId, PAYROLL_ONLY);
    if (!adjustment) return;
    const run = await ctx.db.get(adjustment.runId);
    if (!run || run.status !== "Borrador") throw new ConvexError("Solo se puede editar en borrador.");
    await ctx.db.delete(adjustment._id);
    await recalcPayment(ctx, adjustment.paymentId);
    await logPayroll(ctx, run, `Se quitó el ${adjustment.kind.toLowerCase()} «${adjustment.concept}» de ${money.format(adjustment.amount)}`);
  },
});

export const confirmRun = mutation({
  args: { runId: v.id("payroll_runs") },
  handler: async (ctx, args) => {
    const { doc: run } = await requireManagerDoc(ctx, "payroll_runs", args.runId, PAYROLL_ONLY);
    if (!run) throw new ConvexError("Lote no encontrado.");
    if (run.status !== "Borrador") throw new ConvexError("Solo se puede confirmar un borrador.");
    const payments = await ctx.db.query("payroll_payments").withIndex("by_runId", (q) => q.eq("runId", run._id)).collect();
    if (!payments.length) throw new ConvexError("La nómina no tiene trabajadores.");
    for (const payment of payments) {
      const selectedAdvances = await ctx.db
        .query("payroll_payment_advances")
        .withIndex("by_paymentId", (q) => q.eq("paymentId", payment._id))
        .collect();
      const advanceAmount = money.sum(selectedAdvances.map((item) => item.amount));
      const netAmount = money.sub(money.add(payment.salaryAmount, payment.incomeAmount), money.add(payment.manualDeductionAmount, advanceAmount));
      if (money.compare(money.add(payment.salaryAmount, payment.incomeAmount), 0) <= 0) throw new ConvexError(`${payment.workerName} no tiene sueldo ni ingresos.`);
      if (netAmount < 0) throw new ConvexError(`Los descuentos y anticipos superan lo que gana ${payment.workerName}.`);
      await ctx.db.patch(payment._id, { advanceAmount, netAmount, status: "Confirmado", updatedAt: Date.now() });
      for (const advanceLink of selectedAdvances) {
        const advance = await ctx.db.get(advanceLink.advanceId);
        // Solo pendientes: uno reservado o aplicado ya se está descontando en otro mes
        if (!advance || advance.status !== "Pendiente") {
          throw new ConvexError(`Un anticipo de ${payment.workerName} ya no está disponible: quítalo de este lote.`);
        }
        await ctx.db.patch(advance._id, {
          status: "Reservado",
          reservedPayrollRunId: run._id,
          reservedAt: Date.now(),
          updatedAt: Date.now(),
        });
      }
    }
    await ctx.db.patch(run._id, { status: "Confirmado", confirmedAt: Date.now(), updatedAt: Date.now() });
    await recalcRun(ctx, run._id);
    await logPayroll(ctx, run, "Lote confirmado");
  },
});

export const payPayment = mutation({
  args: {
    paymentId: v.id("payroll_payments"),
    method: v.optional(v.union(v.literal("Efectivo"), v.literal("Banco"), v.literal("Transferencia"))),
    bankId: v.optional(v.id("banks")),
    reference: v.optional(v.string()),
    paidAt: v.number(),
  },
  handler: async (ctx, args) => {
    const { doc: payment } = await requireManagerDoc(ctx, "payroll_payments", args.paymentId, PAYROLL_ONLY);
    if (!payment) throw new ConvexError("Pago no encontrado.");
    const run = await ctx.db.get(payment.runId);
    if (!run || run.status !== "Confirmado") throw new ConvexError("Solo se puede pagar un lote confirmado.");
    if (payment.status !== "Confirmado") throw new ConvexError("Este pago no está pendiente.");
    let financeTransactionId: Id<"finance_transactions"> | undefined;
    const bankId = args.method === "Efectivo" ? undefined : args.bankId;
    const account = bankId ? await ctx.db.get(bankId) : null;
    if (bankId && account?.orgId !== payment.orgId) throw new ConvexError("Cuenta bancaria no válida para este taller.");
    if (account?.status === "Inactivo") throw new ConvexError("La cuenta bancaria está inactiva.");
    if (payment.netAmount > 0) {
      if (!args.method) throw new ConvexError("Selecciona método de pago.");
      const sessionId = await getOpenSessionId(ctx, payment.orgId);
      if (args.method === "Efectivo" && !sessionId) throw new ConvexError("No hay una caja diaria abierta para registrar pagos en efectivo.");
      if (args.method !== "Efectivo" && !args.bankId) throw new ConvexError("Selecciona una cuenta bancaria.");
      if (args.method === "Efectivo") await assertCashCurrent(ctx, sessionId!);
      if (args.method === "Efectivo") await assertCashAvailable(ctx, payment.orgId, sessionId!, payment.netAmount);
      financeTransactionId = await ctx.db.insert("finance_transactions", {
        orgId: payment.orgId,
        sessionId: sessionId ?? undefined,
        kind: "Egreso",
        flow: "Salida",
        method: args.method,
        bankId,
        paymentId: `nomina-${String(payment._id)}`,
        amount: payment.netAmount,
        grossAmount: payment.netAmount,
        netAmount: payment.netAmount,
        description: `Pago de nómina - ${payment.workerName} - ${run.name}`,
        source: "Nómina",
        sourceModule: "nomina",
        sourceId: String(payment._id),
        workerId: payment.workerId,
        confirmedAt: args.paidAt,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        status: "Confirmada",
      });
      if (bankId) await adjustBankBalance(ctx, bankId, -payment.netAmount);
    }
    await ctx.db.patch(payment._id, {
      status: "Pagado",
      paidAt: args.paidAt,
      paymentMethod: args.method,
      bankId,
      reference: args.reference?.trim() || undefined,
      financeTransactionId,
      updatedAt: Date.now(),
    });
    const advances = await ctx.db.query("salary_advances").withIndex("by_org_and_status", (q) => q.eq("orgId", payment.orgId).eq("status", "Reservado")).collect();
    for (const advance of advances.filter((advance) => String(advance.reservedPayrollRunId) === String(run._id) && String(advance.workerId) === String(payment.workerId))) {
      await ctx.db.patch(advance._id, {
        status: "Aplicado",
        appliedPayrollRunId: run._id,
        appliedPayrollPaymentId: payment._id,
        appliedPeriodYear: run.periodYear,
        appliedPeriodMonth: run.periodMonth,
        appliedAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
    const payments = await ctx.db.query("payroll_payments").withIndex("by_runId", (q) => q.eq("runId", run._id)).collect();
    if (payments.every((item) => item._id === payment._id || item.status === "Pagado")) {
      await ctx.db.patch(run._id, { status: "Pagado", updatedAt: Date.now() });
    }
    await logPayroll(ctx, run, `Pagado a ${payment.workerName}: ${money.format(payment.netAmount)} (${args.method})`);
  },
});

export const undoPaidPayment = mutation({
  args: { paymentId: v.id("payroll_payments") },
  handler: async (ctx, args) => {
    const { doc: payment } = await requireManagerDoc(ctx, "payroll_payments", args.paymentId, PAYROLL_ONLY);
    if (!payment) throw new ConvexError("Pago no encontrado.");
    const run = await ctx.db.get(payment.runId);
    // Al pagar el último, el lote queda «Pagado»: revertir un pago lo devuelve a «Confirmado»
    if (!run || (run.status !== "Confirmado" && run.status !== "Pagado")) throw new ConvexError("No se puede anular pagos de un lote anulado o en borrador.");
    if (payment.status !== "Pagado") throw new ConvexError("El pago no está pagado.");
    if (payment.financeTransactionId) {
      const tx = await ctx.db.get(payment.financeTransactionId);
      // Misma reversa que en Finanzas: respeta las cajas y conciliaciones ya cerradas
      if (tx && tx.status === "Confirmada" && !tx.reversedById) {
        if (tx.method === "Efectivo" && !(await getOpenSessionId(ctx, tx.orgId))) {
          throw new ConvexError("Abre la caja para revertir un pago en efectivo.");
        }
        await ctx.runMutation(internal.finances.reverseTransaction, { transactionId: tx._id });
      }
    }
    const advances = await ctx.db.query("salary_advances").withIndex("by_workerId", (q) => q.eq("workerId", payment.workerId)).collect();
    for (const advance of advances.filter((advance) => String(advance.appliedPayrollPaymentId) === String(payment._id))) {
      await ctx.db.patch(advance._id, {
        status: "Reservado",
        appliedPayrollRunId: undefined,
        appliedPayrollPaymentId: undefined,
        appliedPeriodYear: undefined,
        appliedPeriodMonth: undefined,
        appliedAt: undefined,
        updatedAt: Date.now(),
      });
    }
    if (run.status === "Pagado") await ctx.db.patch(run._id, { status: "Confirmado", updatedAt: Date.now() });
    await ctx.db.patch(payment._id, {
      status: "Confirmado",
      paidAt: undefined,
      paymentMethod: undefined,
      bankId: undefined,
      reference: undefined,
      financeTransactionId: undefined,
      updatedAt: Date.now(),
    });
    await logPayroll(ctx, run, `Se revirtió el pago a ${payment.workerName} (${money.format(payment.netAmount)})`);
  },
});

export const annulRun = mutation({
  args: { runId: v.id("payroll_runs"), reason: v.string() },
  handler: async (ctx, args) => {
    const { doc: run } = await requireManagerDoc(ctx, "payroll_runs", args.runId, PAYROLL_ONLY);
    if (!run) throw new ConvexError("Lote no encontrado.");
    if (run.status === "Pagado") throw new ConvexError("No se puede anular un lote pagado.");
    if (!args.reason.trim()) throw new ConvexError("El motivo es obligatorio.");
    const payments = await ctx.db.query("payroll_payments").withIndex("by_runId", (q) => q.eq("runId", run._id)).collect();
    if (payments.some((payment) => payment.status === "Pagado")) throw new ConvexError("Anula pagos individuales antes de anular el lote.");
    const advanceLinks = await ctx.db.query("payroll_payment_advances").withIndex("by_runId", (q) => q.eq("runId", run._id)).collect();
    const advances = await ctx.db.query("salary_advances").withIndex("by_org_and_status", (q) => q.eq("orgId", run.orgId).eq("status", "Reservado")).collect();
    for (const advance of advances.filter((advance) => String(advance.reservedPayrollRunId) === String(run._id))) {
      await ctx.db.patch(advance._id, {
        status: "Pendiente",
        reservedPayrollRunId: undefined,
        reservedAt: undefined,
        updatedAt: Date.now(),
      });
    }
    for (const payment of payments) await ctx.db.patch(payment._id, { status: "Anulado", updatedAt: Date.now() });
    for (const link of advanceLinks) await ctx.db.delete(link._id);
    await ctx.db.patch(run._id, { status: "Anulado", annulReason: args.reason.trim(), annulledAt: Date.now(), updatedAt: Date.now() });
    await logPayroll(ctx, run, `Lote anulado: ${args.reason.trim()}`);
  },
});

/** Solo borradores y anulados: en ellos no hay dinero pagado ni anticipos retenidos. */
export const deleteRun = mutation({
  args: { runId: v.id("payroll_runs") },
  handler: async (ctx, args) => {
    const { doc: run } = await requireManagerDoc(ctx, "payroll_runs", args.runId, PAYROLL_ONLY);
    if (run.status !== "Borrador" && run.status !== "Anulado") throw new ConvexError("Solo se puede borrar un lote en borrador o anulado. Anúlalo primero.");
    const links = await ctx.db.query("payroll_payment_advances").withIndex("by_runId", (q) => q.eq("runId", run._id)).collect();
    const adjustments = await ctx.db.query("payroll_adjustments").withIndex("by_runId", (q) => q.eq("runId", run._id)).collect();
    const payments = await ctx.db.query("payroll_payments").withIndex("by_runId", (q) => q.eq("runId", run._id)).collect();
    for (const doc of [...links, ...adjustments, ...payments]) await ctx.db.delete(doc._id);
    await ctx.db.delete(run._id);
    await logPayroll(ctx, run, "Lote borrado");
  },
});
