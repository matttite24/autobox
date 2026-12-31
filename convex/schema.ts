import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

export const expenseCategory = v.union(v.literal("Vivienda"), v.literal("Alimentación"), v.literal("Transporte"), v.literal("Combustible"), v.literal("Otros"));
export const expenseDocument = v.union(v.literal("Factura"), v.literal("Nota de venta"), v.literal("DNA"));

const closingMovement = v.object({
  id: v.id("finance_transactions"),
  at: v.number(),
  description: v.string(),
  flow: v.union(v.literal("Ingreso"), v.literal("Salida")),
  amount: v.number(),
});
const closingCollection = v.object({
  id: v.id("finance_transactions"),
  at: v.number(),
  description: v.string(),
  method: v.union(v.literal("Transferencia"), v.literal("Tarjeta")),
  amount: v.number(), // lo que pagó el cliente
  commission: v.number(),
  target: v.optional(v.string()), // cuenta bancaria o red de cobro
});

export default defineSchema({
  ...authTables,
  organizations: defineTable({
    name: v.string(),
  }),

  memberships: defineTable({
    userId: v.id("users"),
    orgId: v.id("organizations"),
    role: v.union(v.literal("owner"), v.literal("admin"), v.literal("member")),
  })
    .index("by_user", ["userId"])
    .index("by_org", ["orgId"])
    .index("by_user_org", ["userId", "orgId"]),

  invitations: defineTable({
    orgId: v.id("organizations"),
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("member")),
    invitedBy: v.id("users"),
    createdAt: v.number(),
    // Huella de la clave del enlace; las invitaciones anteriores no la tienen y ya no sirven
    tokenHash: v.optional(v.string()),
    expiresAt: v.optional(v.number()),
  })
    .index("by_org", ["orgId"])
    .index("by_tokenHash", ["tokenHash"])
    .index("by_org_and_email", ["orgId", "email"]),

  organization_settings: defineTable({
    orgId: v.id("organizations"),
    commercialName: v.string(),
    fiscalName: v.optional(v.string()),
    ruc: v.optional(v.string()),
    address: v.optional(v.string()),
    contact: v.optional(v.string()),
    website: v.optional(v.string()),
    legalRepresentative: v.optional(v.string()),
    taxRate: v.number(),
    zeroTaxRate: v.number(),
    roundingMode: v.union(v.literal("none"), v.literal("nearest"), v.literal("up"), v.literal("down")),
    currency: v.string(),
    enabledPaymentMethods: v.array(
      v.union(v.literal("Efectivo"), v.literal("Tarjeta"), v.literal("Transferencia"))
    ),
    profitPlans: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        percentage: v.number(),
        rounding: v.union(v.literal("none"), v.literal("nearest"), v.literal("up"), v.literal("down")),
      })
    ),
    defaultProfitPlanId: v.optional(v.string()),
    orderTemplate: v.optional(v.string()),
    saleTemplate: v.optional(v.string()),
    templates: v.optional(v.array(v.object({
      id: v.string(),
      name: v.string(),
      kind: v.union(v.literal("orden"), v.literal("cotizacion"), v.literal("venta"), v.literal("etiqueta"), v.literal("ticket"), v.literal("custom")),
      format: v.literal("html"),
      content: v.string(),
      updatedAt: v.number(),
    }))),
    blockTemplates: v.optional(v.string()),
    // Restos de la integración anterior: ya no se usan, pero hay ajustes guardados con ellos
    datilApiKey: v.optional(v.string()),
    datilCertPassword: v.optional(v.string()),
    datilAmbiente: v.optional(v.union(v.literal(1), v.literal(2))),
    datilEstablecimiento: v.optional(v.string()),
    datilPuntoEmision: v.optional(v.string()),
    datilObligadoContabilidad: v.optional(v.union(v.literal("SI"), v.literal("NO"))),
    allowNegativeStock: v.optional(v.boolean()),
    assetConfig: v.optional(v.object({
      assetLabel: v.string(),
      assetLabelPlural: v.string(),
      assetIcon: v.optional(v.string()),
      identifierLabel: v.string(),
      useIdentifier: v.boolean(),
      useYear: v.boolean(),
      useColor: v.boolean(),
      useVIN: v.boolean(),
      useSerial: v.boolean(),
      useMileage: v.boolean(),
      useEngineSize: v.boolean(),
      useTireSize: v.boolean(),
    })),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_and_defaultProfitPlanId", ["orgId", "defaultProfitPlanId"]),

  // Facturación electrónica del taller (COUNTELSEG). El token no sale del servidor.
  // Cuentas de COUNTELSEG: un taller puede facturar con varios RUC
  billing_config: defineTable({
    orgId: v.id("organizations"),
    nombre: v.string(),
    ruc: v.string(),
    activa: v.boolean(), // una quitada con facturas se conserva para poder seguirlas
    ambiente: v.union(v.literal("PRUEBAS"), v.literal("PRODUCCION")),
    establecimiento: v.string(),
    puntoEmision: v.string(),
    token: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_org", ["orgId"]),

  countelseg_invoices: defineTable({
    orgId: v.id("organizations"),
    sourceType: v.union(v.literal("venta"), v.literal("orden"), v.literal("historica")),
    sourceId: v.string(),
    cuentaId: v.id("billing_config"),
    cuentaNombre: v.string(), // «Nombre · RUC» al emitir
    ambiente: v.union(v.literal("PRUEBAS"), v.literal("PRODUCCION")),
    referencia: v.string(),
    estado: v.union(
      v.literal("EN_COLA"), v.literal("ENVIANDO"), v.literal("RECHAZADA"), v.literal("INCIERTA"),
      v.literal("PENDIENTE"), v.literal("RECIBIDA"), v.literal("AUTORIZADO"), v.literal("ENVIADO"),
      v.literal("ERROR_CORREO"), v.literal("ERROR"),
    ),
    payload: v.string(), // JSON exacto de lo enviado
    totalEstimado: v.number(),
    apiId: v.optional(v.number()),
    serie: v.optional(v.string()),
    numero: v.optional(v.string()),
    claveAcceso: v.optional(v.string()),
    total: v.optional(v.number()),
    mensaje: v.optional(v.string()),
    ultimaRespuesta: v.optional(v.string()),
    consultas: v.number(),
    proximaAccionEn: v.optional(v.number()),
    pdfId: v.optional(v.id("_storage")),
    xmlId: v.optional(v.id("_storage")),
    resolucion: v.optional(v.object({ userId: v.id("users"), at: v.number(), nota: v.string() })),
    createdAt: v.number(),
  })
    .index("by_source", ["sourceId", "ambiente"])
    .index("by_org", ["orgId"])
    .index("by_proxima_accion", ["proximaAccionEn"]),

  countelseg_credit_notes: defineTable({
    orgId: v.id("organizations"),
    invoiceId: v.id("countelseg_invoices"),
    ambiente: v.union(v.literal("PRUEBAS"), v.literal("PRODUCCION")),
    referencia: v.string(), // una por devolución; no cambia al reenviar
    estado: v.union(
      v.literal("EN_COLA"), v.literal("ENVIANDO"), v.literal("RECHAZADA"), v.literal("INCIERTA"),
      v.literal("PENDIENTE"), v.literal("RECIBIDA"), v.literal("AUTORIZADO"), v.literal("ENVIADO"),
      v.literal("ERROR_CORREO"), v.literal("ERROR"), v.literal("ANULADA"),
    ),
    motivo: v.string(),
    payload: v.string(),
    // La nota no mueve stock ni caja: queda pendiente hasta que alguien lo revise
    devuelto: v.array(v.object({ nombre: v.string(), cantidad: v.number() })),
    revisada: v.optional(v.object({ userId: v.id("users"), at: v.number() })),
    apiId: v.optional(v.number()),
    serie: v.optional(v.string()),
    numero: v.optional(v.string()),
    claveAcceso: v.optional(v.string()),
    total: v.optional(v.number()),
    mensaje: v.optional(v.string()),
    ultimaRespuesta: v.optional(v.string()),
    consultas: v.number(),
    proximaAccionEn: v.optional(v.number()),
    pdfId: v.optional(v.id("_storage")),
    xmlId: v.optional(v.id("_storage")),
    resolucion: v.optional(v.object({ userId: v.id("users"), at: v.number(), nota: v.string() })),
    createdAt: v.number(),
  })
    .index("by_invoice", ["invoiceId"])
    .index("by_proxima_accion", ["proximaAccionEn"]),

  // Órdenes del sistema anterior: solo consulta. No tocan stock, caja, numeración ni facturación
  // Cómo se concilió cada nombre antiguo, para proponerlo la próxima vez
  legacy_matches: defineTable({
    orgId: v.id("organizations"),
    kind: v.union(v.literal("service"), v.literal("part")),
    key: v.string(),
    inventoryId: v.optional(v.id("inventory")),
    serviceId: v.optional(v.id("services")),
  }).index("by_org_kind_key", ["orgId", "kind", "key"]),
  legacy_orders: defineTable({
    orgId: v.id("organizations"),
    number: v.string(), // el del sistema anterior, p. ej. «ODS-3729»
    date: v.number(),
    completedAt: v.optional(v.number()),
    status: v.string(),
    closed: v.boolean(),
    type: v.optional(v.string()),
    customerName: v.string(),
    clientId: v.optional(v.id("clients")),
    vehicleId: v.optional(v.id("vehicles")),
    plate: v.string(),
    vehicleName: v.string(),
    mileage: v.optional(v.number()),
    total: v.number(),
    paid: v.number(),
    items: v.array(
      v.object({
        kind: v.union(v.literal("service"), v.literal("part")),
        name: v.string(),
        quantity: v.number(),
        unit: v.string(),
        unitPrice: v.number(),
      }),
    ),
    reason: v.optional(v.string()),
    notes: v.optional(v.string()),
    contract: v.optional(v.string()),
    replacedBy: v.optional(v.number()), // número de la orden nueva que la continúa
    searchText: v.optional(v.string()), // Palabras sin repetir para el índice de búsqueda
    facturacionStatus: v.optional(v.union(v.literal("pendiente"), v.literal("enviando"), v.literal("enviada"), v.literal("error"))),
    facturacionLabel: v.optional(v.string()),
    facturacionCuentaId: v.optional(v.id("billing_config")),
    facturacionCuenta: v.optional(v.string()),
  })
    .searchIndex("search_text", { searchField: "searchText", filterFields: ["orgId"] })
    .index("by_org_number", ["orgId", "number"])
    .index("by_org_date", ["orgId", "date"])
    .index("by_org_closed_date", ["orgId", "closed", "date"])
    .index("by_client", ["clientId", "date"])
    .index("by_vehicle", ["vehicleId", "date"]),

  // Conteo por día del historial anterior (ver lib/legacySummary.ts)
  legacy_summaries: defineTable({ orgId: v.id("organizations"), days: v.array(v.array(v.number())), vehiclesDated: v.optional(v.boolean()) }).index("by_org", ["orgId"]),

  cash_sessions: defineTable({
    orgId: v.id("organizations"),
    openingAmount: v.number(),
    openingDate: v.optional(v.number()),
    openedBy: v.optional(v.string()),
    openedAt: v.number(),
    closedAt: v.optional(v.number()),
    closingAmount: v.optional(v.number()), // efectivo contado y retirado
    // Arqueo
    expectedAmount: v.optional(v.number()),
    difference: v.optional(v.number()), // contado − esperado
    closedBy: v.optional(v.string()),
    closingNotes: v.optional(v.string()),
    status: v.union(v.literal("open"), v.literal("closed")),
    // El depósito bancario en el que se llevó el efectivo de este cierre
    depositId: v.optional(v.id("finance_transactions")),
    totals: v.optional(v.object({
      transferencias: v.number(),
      tarjetas: v.number(),
      comisiones: v.number(),
      cuentas: v.array(v.object({ name: v.string(), amount: v.number() })),
      redes: v.array(v.object({ name: v.string(), amount: v.number() })),
    })),
    // Cierres de las primeras horas: llevaban las listas aquí (ahora en `cash_closing_details`)
    movements: v.optional(v.array(closingMovement)),
    collections: v.optional(v.array(closingCollection)),
  })
    .index("by_org_and_status", ["orgId", "status"])
    .index("by_org_and_openedAt", ["orgId", "openedAt"]),

  // La lista de movimientos de cada cierre, tal como estaba al cerrar
  cash_closing_details: defineTable({
    orgId: v.id("organizations"),
    sessionId: v.id("cash_sessions"),
    movements: v.array(closingMovement),
    collections: v.array(closingCollection),
  }).index("by_sessionId", ["sessionId"]),

  finance_transactions: defineTable({
    orgId: v.id("organizations"),
    sessionId: v.optional(v.id("cash_sessions")),
    kind: v.union(
      v.literal("Cobro"),
      v.literal("Pago"),
      v.literal("Egreso"),
      v.literal("Anticipo"),
      v.literal("Liquidación"),
      v.literal("Movimiento bancario"),
      v.literal("Ajuste")
    ),
    flow: v.union(v.literal("Ingreso"), v.literal("Salida")),
    method: v.union(
      v.literal("Efectivo"),
      v.literal("Tarjeta"),
      v.literal("Transferencia"),
      v.literal("Banco")
    ),
    bankId: v.optional(v.id("banks")),
    paymentNetworkId: v.optional(v.id("payment_networks")),
    paymentId: v.optional(v.string()),
    reference: v.optional(v.string()), // número de comprobante
    cashSessionIds: v.optional(v.array(v.id("cash_sessions"))), // cajas cuyo efectivo se depositó
    reconciliationId: v.optional(v.id("bank_reconciliations")), // Marcado en la conciliación bancaria
    grossAmount: v.optional(v.number()),
    commissionRate: v.optional(v.number()),
    commissionAmount: v.optional(v.number()),
    netAmount: v.optional(v.number()),
    groupId: v.optional(v.string()),
    amount: v.number(),
    description: v.string(),
    source: v.string(),
    sourceModule: v.optional(v.union(
      v.literal("ordenes"),
      v.literal("ventas"),
      v.literal("compras"),
      v.literal("nomina"),
      v.literal("gastos"),
      v.literal("manual")
    )),
    expenseCategory: v.optional(expenseCategory),
    documentType: v.optional(expenseDocument),
    documentNumber: v.optional(v.string()),
    sourceId: v.optional(v.string()),
    workerId: v.optional(v.id("clients")),
    confirmedAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
    status: v.union(v.literal("Confirmada"), v.literal("Anulada")),
    // Devolución de efectivo de una caja ya cerrada: enlaza la contrapartida con su original para no repetirla
    reversalOfId: v.optional(v.id("finance_transactions")),
    reversedById: v.optional(v.id("finance_transactions")),
  })
    .index("by_bank_confirmedAt", ["bankId", "confirmedAt"])
    .index("by_reconciliation", ["reconciliationId"])
    .index("by_org_and_confirmedAt", ["orgId", "confirmedAt"])
    .index("by_org_and_sessionId", ["orgId", "sessionId"])
    .index("by_org_and_sourceModule", ["orgId", "sourceModule"])
    .index("by_org_and_sourceModule_and_confirmedAt", ["orgId", "sourceModule", "confirmedAt"])
    // Los cobros y pagos de un documento, sin leer los de todo el taller
    .index("by_org_and_sourceId_and_paymentId", ["orgId", "sourceId", "paymentId"]),

  payment_networks: defineTable({
    orgId: v.id("organizations"),
    name: v.string(),
    alias: v.optional(v.string()),
    commissionRate: v.number(),
    status: v.union(v.literal("Activo"), v.literal("Inactivo")),
    currentBalance: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_and_status", ["orgId", "status"]),

  // Conciliación mensual de una cuenta contra su estado de cuenta
  bank_reconciliations: defineTable({
    orgId: v.id("organizations"),
    bankId: v.id("banks"),
    year: v.number(),
    month: v.number(),
    from: v.number(),
    to: v.number(),
    openingBalance: v.number(),
    closingBalance: v.number(),
    status: v.union(v.literal("Abierta"), v.literal("Cerrada")),
    closedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_bank_period", ["bankId", "year", "month"]),

  banks: defineTable({
    orgId: v.id("organizations"),
    name: v.string(),
    bankName: v.optional(v.string()),
    accountNumber: v.optional(v.string()),
    initialBalance: v.optional(v.number()),
    currentBalance: v.number(),
    status: v.union(v.literal("Activo"), v.literal("Inactivo")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_and_status", ["orgId", "status"]),

  clients: defineTable({
    orgId: v.id("organizations"),
    type: v.optional(v.union(
      v.literal("Cliente"),
      v.literal("Proveedor"),
      v.literal("Trabajador")
    )),
    roles: v.optional(v.array(v.union(
      v.literal("Cliente"),
      v.literal("Proveedor"),
      v.literal("Trabajador")
    ))),
    name: v.string(),
    documentId: v.optional(v.string()), // RUC/CI
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    company: v.optional(v.string()),
    address: v.optional(v.string()),
    notes: v.optional(v.string()),
    baseSalary: v.optional(v.number()),
    employmentStatus: v.optional(v.union(v.literal("Activo"), v.literal("Inactivo"))),
    hireDate: v.optional(v.number()),
    jobTitle: v.optional(v.string()),
    employmentNotes: v.optional(v.string()),
  })
    .index("by_org", ["orgId"])
    .index("by_org_and_documentId", ["orgId", "documentId"])
    .index("by_org_and_type", ["orgId", "type"])
    .searchIndex("search_name", { searchField: "name", filterFields: ["orgId"] }),

  payroll_runs: defineTable({
    orgId: v.id("organizations"),
    periodYear: v.number(),
    periodMonth: v.number(),
    name: v.string(),
    status: v.union(v.literal("Borrador"), v.literal("Confirmado"), v.literal("Pagado"), v.literal("Anulado")),
    totalSalary: v.number(),
    totalIncome: v.number(),
    totalManualDeductions: v.number(),
    totalAdvances: v.number(),
    totalNet: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
    confirmedAt: v.optional(v.number()),
    annulledAt: v.optional(v.number()),
    annulReason: v.optional(v.string()),
  })
    .index("by_org", ["orgId"])
    .index("by_org_and_periodYear_and_periodMonth", ["orgId", "periodYear", "periodMonth"])
    .index("by_org_and_status", ["orgId", "status"]),

  payroll_payments: defineTable({
    orgId: v.id("organizations"),
    runId: v.id("payroll_runs"),
    workerId: v.id("clients"),
    workerName: v.string(),
    salaryAmount: v.number(),
    incomeAmount: v.number(),
    manualDeductionAmount: v.number(),
    advanceAmount: v.number(),
    netAmount: v.number(),
    status: v.union(v.literal("Borrador"), v.literal("Confirmado"), v.literal("Pagado"), v.literal("Anulado")),
    notes: v.optional(v.string()),
    paidAt: v.optional(v.number()),
    paymentMethod: v.optional(v.union(v.literal("Efectivo"), v.literal("Banco"), v.literal("Transferencia"))),
    bankId: v.optional(v.id("banks")),
    reference: v.optional(v.string()),
    financeTransactionId: v.optional(v.id("finance_transactions")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_runId", ["runId"])
    .index("by_workerId", ["workerId"])
    .index("by_runId_and_workerId", ["runId", "workerId"])
    .index("by_org_and_status", ["orgId", "status"]),

  payroll_adjustments: defineTable({
    orgId: v.id("organizations"),
    runId: v.id("payroll_runs"),
    paymentId: v.id("payroll_payments"),
    kind: v.union(v.literal("Ingreso"), v.literal("Descuento")),
    concept: v.string(),
    amount: v.number(),
    notes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_runId", ["runId"])
    .index("by_paymentId", ["paymentId"]),

  payroll_payment_advances: defineTable({
    orgId: v.id("organizations"),
    runId: v.id("payroll_runs"),
    paymentId: v.id("payroll_payments"),
    workerId: v.id("clients"),
    advanceId: v.id("salary_advances"),
    amount: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_runId", ["runId"])
    .index("by_paymentId", ["paymentId"])
    .index("by_advanceId", ["advanceId"])
    .index("by_paymentId_and_advanceId", ["paymentId", "advanceId"]),

  salary_advances: defineTable({
    orgId: v.id("organizations"),
    workerId: v.id("clients"),
    financeTransactionId: v.id("finance_transactions"),
    amount: v.number(),
    status: v.union(v.literal("Pendiente"), v.literal("Reservado"), v.literal("Aplicado"), v.literal("Anulado")),
    requestedAt: v.number(),
    reservedPayrollRunId: v.optional(v.id("payroll_runs")),
    appliedPayrollRunId: v.optional(v.id("payroll_runs")),
    appliedPayrollPaymentId: v.optional(v.id("payroll_payments")),
    appliedPeriodYear: v.optional(v.number()),
    appliedPeriodMonth: v.optional(v.number()),
    reservedAt: v.optional(v.number()),
    appliedAt: v.optional(v.number()),
    annulledAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_workerId", ["workerId"])
    .index("by_org_and_status", ["orgId", "status"])
    .index("by_financeTransactionId", ["financeTransactionId"]),
  vehicles: defineTable({
    legacyVisit: v.optional(v.number()), // Última visita en el sistema anterior
    orgId: v.id("organizations"),
    // Sin valor = propietario pendiente de asignar (llega así desde una importación)
    clientId: v.optional(v.id("clients")),
    pendingOwner: v.optional(v.string()), // Nombre que traía el archivo
    plate: v.string(), // Vacía = sin placa todavía
    // Placa sin guiones ni mayúsculas, para buscar repetidas por índice
    plateKey: v.optional(v.string()),
    make: v.string(),
    model: v.string(),
    // Versión del modelo, por ejemplo "LT", "Sport" o "4x4"
    version: v.optional(v.string()),
    notes: v.optional(v.string()),
    pin: v.optional(v.string()),
    year: v.optional(v.number()),
    color: v.optional(v.string()),
    vin: v.optional(v.string()),
    serialNumber: v.optional(v.string()),
    engineSize: v.optional(v.string()),
    tireSize: v.optional(v.string()),
    mileage: v.optional(v.number()),
    nextMileage: v.optional(v.number()),
  })
    .index("by_client", ["clientId"])
    .index("by_org_client", ["orgId", "clientId"])
    .index("by_org", ["orgId"])
    .index("by_org_and_plateKey", ["orgId", "plateKey"])
    .index("by_plateKey", ["plateKey"])
    .searchIndex("search_plate", { searchField: "plate", filterFields: ["orgId"] })
    .searchIndex("search_make", { searchField: "make", filterFields: ["orgId"] })
    .searchIndex("search_model", { searchField: "model", filterFields: ["orgId"] }),

  // Cuándo se espera a un vehículo; puede convertirse en orden de trabajo
  appointments: defineTable({
    orgId: v.id("organizations"),
    date: v.string(), // "yyyy-MM-dd"
    time: v.optional(v.string()), // "HH:mm"
    clientId: v.optional(v.id("clients")),
    vehicleId: v.optional(v.id("vehicles")),
    clientName: v.string(), // También sirve para quien aún no está registrado
    phone: v.optional(v.string()),
    reason: v.string(),
    status: v.union(v.literal("pendiente"), v.literal("convertida"), v.literal("cancelada")),
    workOrderId: v.optional(v.id("work_orders")),
    createdBy: v.optional(v.id("users")),
  })
    .index("by_org_and_date", ["orgId", "date"])
    .index("by_org_and_status_and_date", ["orgId", "status", "date"]),

  work_orders: defineTable({
    orgId: v.id("organizations"),
    // IVA con el que se creó el documento
    taxRate: v.optional(v.number()),
    legacyNumber: v.optional(v.string()), // número de la orden del sistema anterior de la que proviene
    number: v.optional(v.number()),
    clientId: v.id("clients"),
    vehicleId: v.optional(v.id("vehicles")), // Optional temporarily to avoid breaking old data
    vehicle: v.optional(v.string()), // Legacy field
    assignedWorkerId: v.optional(v.id("clients")), // Técnico asignado (type=Trabajador)
    estimatedDeliveryDate: v.optional(v.number()), // Timestamp de fecha estimada de entrega
    statusChangedAt: v.optional(v.number()), // Cuándo entró al estado actual (para la antigüedad en el tablero)
    completedAt: v.optional(v.number()), // Cuándo se entregó o completó por primera vez (día del ingreso)
    // Cerrada con saldo: el cliente paga hasta `dueDate`. `paidAt` aparece al quedar sin saldo.
    credit: v.optional(v.object({
      dueDate: v.number(),
      grantedAt: v.number(),
      grantedBy: v.optional(v.id("users")),
      note: v.optional(v.string()),
      paidAt: v.optional(v.number()),
    })),
    issue: v.optional(v.string()), // Legacy field
    symptoms: v.optional(v.string()),
    symptomsChecked: v.optional(v.array(v.number())),
    symptomsVoided: v.optional(v.array(v.number())), // Motivos anulados (número de línea)
    inspection: v.optional(v.string()),
    mileage: v.optional(v.number()),
    nextMileage: v.optional(v.number()),
    status: v.union(
      v.literal("Pendiente"),
      v.literal("En Progreso"),
      v.literal("Listo"),
      v.literal("Entregado"),
      v.literal("Completada"),
      v.literal("Cancelada")
    ),
    items: v.optional(
      v.array(
        v.object({
          id: v.string(),
          type: v.union(v.literal("part"), v.literal("labor"), v.literal("service")),
          description: v.string(),
          quantity: v.number(),
          unitPrice: v.number(),
          total: v.number(),
          inventoryId: v.optional(v.id("inventory")),
          lotId: v.optional(v.id("inventory_lots")), // Lote elegido; sin valor = automático
        })
      )
    ),
    payments: v.optional(
      v.array(
        v.object({
          id: v.string(),
          amount: v.number(),
          method: v.union(
            v.literal("Efectivo"),
            v.literal("Tarjeta"),
            v.literal("Transferencia")
          ),
          bankId: v.optional(v.id("banks")),
          networkId: v.optional(v.id("payment_networks")),
          date: v.number(),
          reference: v.optional(v.string()),
        })
      )
    ),
    facturacionStatus: v.optional(v.union(
      v.literal("pendiente"),
      v.literal("enviando"),
      v.literal("enviada"),
      v.literal("error")
    )),
    facturacionLabel: v.optional(v.string()),
    facturacionCuentaId: v.optional(v.id("billing_config")),
    facturacionCuenta: v.optional(v.string()),
    facturadaAt: v.optional(v.number()),
    facturacionAttempts: v.optional(v.number()),
    kind: v.optional(v.union(v.literal("orden"), v.literal("cotizacion"))),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_client", ["clientId"])
    .index("by_org", ["orgId"])
    .index("by_org_and_status_and_kind", ["orgId", "status", "kind"])
    .index("by_org_and_status", ["orgId", "status"])
    .index("by_org_number", ["orgId", "number"])
    .index("by_org_and_kind", ["orgId", "kind"])
    .index("by_org_and_vehicle", ["orgId", "vehicleId"])
    .index("by_org_credit", ["orgId", "credit.paidAt", "credit.dueDate"])
    .index("by_org_status_updated", ["orgId", "status", "updatedAt"])
    .searchIndex("search_symptoms", { searchField: "symptoms", filterFields: ["orgId"] })
    .searchIndex("search_inspection", { searchField: "inspection", filterFields: ["orgId"] }),

  sales: defineTable({
    orgId: v.id("organizations"),
    // IVA con el que se creó el documento
    taxRate: v.optional(v.number()),
    number: v.optional(v.number()),
    completedAt: v.optional(v.number()), // Cuándo se completó por primera vez (día del ingreso)
    clientId: v.optional(v.id("clients")),
    clientName: v.string(),
    status: v.union(
      v.literal("Pendiente"),
      v.literal("Completada"),
      v.literal("Cancelada")
    ),
    items: v.optional(
      v.array(
        v.object({
          id: v.string(),
          type: v.union(v.literal("part"), v.literal("labor"), v.literal("service")),
          description: v.string(),
          quantity: v.number(),
          unitPrice: v.number(),
          total: v.number(),
          inventoryId: v.optional(v.id("inventory")),
          lotId: v.optional(v.id("inventory_lots")), // Lote elegido; sin valor = automático
          // «cero» = IVA 0 %; sin valor, el IVA general de la venta
          vat: v.optional(v.union(v.literal("iva"), v.literal("cero"))),
        })
      )
    ),
    payments: v.optional(
      v.array(
        v.object({
          id: v.string(),
          amount: v.number(),
          method: v.union(
            v.literal("Efectivo"),
            v.literal("Tarjeta"),
            v.literal("Transferencia")
          ),
          bankId: v.optional(v.id("banks")),
          networkId: v.optional(v.id("payment_networks")),
          date: v.number(),
          reference: v.optional(v.string()),
        })
      )
    ),
    facturacionStatus: v.optional(v.union(
      v.literal("pendiente"),
      v.literal("enviando"),
      v.literal("enviada"),
      v.literal("error")
    )),
    facturacionLabel: v.optional(v.string()),
    facturacionCuentaId: v.optional(v.id("billing_config")),
    facturacionCuenta: v.optional(v.string()),
    facturadaAt: v.optional(v.number()),
    facturacionAttempts: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_client", ["clientId"])
    .index("by_org_number", ["orgId", "number"])
    .index("by_org_status_updated", ["orgId", "status", "updatedAt"])
    .searchIndex("search_client_name", {
      searchField: "clientName",
      filterFields: ["orgId"],
    }),

  categories: defineTable({
    orgId: v.id("organizations"),
    name: v.string(),
    parentId: v.optional(v.id("categories")),
  })
    .index("by_org", ["orgId"])
    .index("by_parent", ["orgId", "parentId"]),

  inventory: defineTable({
    orgId: v.id("organizations"),
    name: v.string(),
    brand: v.optional(v.string()), // Marca
    unit: v.optional(v.string()), // Unidad de medida (ver lib/units.ts)
    sku: v.optional(v.string()), // SKU visible
    partNumber: v.optional(v.string()), // Número de parte original (del fabricante)
    altPartNumbers: v.optional(v.string()), // Equivalentes de otras marcas, separados por coma
    code: v.string(), // Código interno
    description: v.optional(v.string()),
    categoryId: v.id("categories"), // Relación con tabla categories
    quantity: v.number(), // Stock actual
    minQuantity: v.optional(v.number()), // Alerta de stock bajo
    costPrice: v.optional(v.number()), // Costo de compra
    salePrice: v.number(), // Precio de venta al público
    supplier: v.optional(v.string()), // Proveedor (texto libre legado)
    supplierIds: v.optional(v.array(v.id("clients"))), // Proveedores vinculados
    searchText: v.optional(v.string()), // Texto normalizado (sin acentos) para el índice de búsqueda
    location: v.optional(v.string()), // Ubicación física (Ej: Estante A1)
    status: v.union(v.literal("Activo"), v.literal("Inactivo")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_minQuantity", ["orgId", "minQuantity"])
    .index("by_org_quantity", ["orgId", "quantity"])
    .index("by_org_sku", ["orgId", "sku"])
    .index("by_org_code", ["orgId", "code"])
    .index("by_category", ["orgId", "categoryId"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["orgId"],
    }),

  // Lotes por proveedor: de dónde viene el stock y a qué costo (ver lib/lots.ts)
  inventory_lots: defineTable({
    orgId: v.id("organizations"),
    inventoryId: v.id("inventory"),
    supplierId: v.optional(v.id("clients")),
    purchaseId: v.optional(v.id("purchases")),
    lineId: v.optional(v.string()), // Línea de la compra que lo creó
    label: v.string(), // Cómo se le llama: factura, stock inicial, importación
    unitCost: v.number(),
    quantity: v.number(), // Lo que entró
    remaining: v.number(), // Lo que queda
    receivedAt: v.number(),
  })
    .index("by_inventory", ["inventoryId", "receivedAt"])
    .index("by_purchase", ["purchaseId"]),

  // Cuánto tomó cada orden o venta de cada lote, para poder devolverlo
  lot_allocations: defineTable({
    orgId: v.id("organizations"),
    docId: v.string(),
    inventoryId: v.id("inventory"),
    lotId: v.id("inventory_lots"),
    quantity: v.number(),
  }).index("by_doc", ["docId", "inventoryId"]),

  // Kardex: cada cambio de existencias de un producto, con su origen. Es un registro inmutable: solo se inserta.
  inventory_counts: defineTable({
    orgId: v.id("organizations"),
    total: v.number(),
    searchReady: v.optional(v.boolean()), // Todos los productos están en inventory_search
    suppliersReady: v.optional(v.boolean()), // Y sus proveedores, en inventory_suppliers
  }).index("by_org", ["orgId"]),

  // Un registro por producto y proveedor: un índice no puede mirar dentro de `supplierIds` (ver lib/inventorySearch.ts)
  inventory_suppliers: defineTable({ orgId: v.id("organizations"), supplierId: v.id("clients"), inventoryId: v.id("inventory") })
    .index("by_supplier", ["orgId", "supplierId"])
    .index("by_inventory", ["inventoryId"]),

  // Roles y texto de búsqueda de cada persona (ver lib/peopleIndex.ts)
  people_index: defineTable({
    orgId: v.id("organizations"),
    clientId: v.id("clients"),
    text: v.string(),
    cliente: v.boolean(),
    proveedor: v.boolean(),
    trabajador: v.boolean(),
  })
    .index("by_person", ["clientId"])
    .index("by_cliente", ["orgId", "cliente"])
    .index("by_proveedor", ["orgId", "proveedor"])
    .index("by_trabajador", ["orgId", "trabajador"])
    .searchIndex("search_text", { searchField: "text", filterFields: ["orgId", "cliente", "proveedor", "trabajador"] }),

  // Cuántas personas hay, en total y por rol
  people_counts: defineTable({
    orgId: v.id("organizations"),
    total: v.number(),
    cliente: v.number(),
    proveedor: v.number(),
    trabajador: v.number(),
    ready: v.boolean(), // Todas las personas del taller están en people_index
  }).index("by_org", ["orgId"]),

  // Texto de búsqueda de cada producto (ver lib/inventorySearch.ts)
  inventory_search: defineTable({ orgId: v.id("organizations"), inventoryId: v.id("inventory"), text: v.string() })
    .index("by_inventory", ["inventoryId"])
    .searchIndex("search_text", { searchField: "text", filterFields: ["orgId"] }),

  work_order_events: defineTable({
    orgId: v.id("organizations"),
    orderId: v.id("work_orders"),
    userId: v.optional(v.id("users")),
    at: v.number(),
    kind: v.union(v.literal("creada"), v.literal("estado"), v.literal("item"), v.literal("pago"), v.literal("motivo"), v.literal("dato")),
    text: v.string(),
    ref: v.optional(v.string()),
    when: v.optional(v.number()),
  })
    .index("by_order", ["orderId"])
    .index("by_org", ["orgId"]),

  activity_events: defineTable({
    orgId: v.id("organizations"),
    area: v.union(v.literal("ordenes"), v.literal("ventas"), v.literal("compras"), v.literal("caja"), v.literal("nomina")),
    refId: v.optional(v.string()),
    label: v.optional(v.string()),
    userId: v.optional(v.id("users")),
    at: v.number(),
    text: v.string(),
  })
    .index("by_org_and_at", ["orgId", "at"])
    .index("by_org_and_area_and_at", ["orgId", "area", "at"])
    .index("by_org_and_refId_and_at", ["orgId", "refId", "at"]),

  inventory_movements: defineTable({
    orgId: v.id("organizations"),
    inventoryId: v.id("inventory"),
    // Unidades que entran (+) o salen (-)
    delta: v.number(),
    quantityAfter: v.number(),
    source: v.union(
      v.literal("alta"),
      v.literal("importacion"),
      v.literal("orden"),
      v.literal("venta"),
      v.literal("compra"),
      v.literal("ajuste"),
    ),
    // Documento que originó el movimiento (id) y cómo se le llama a las personas (ORD-0010, VTA-0003, AJ-0004…)
    sourceId: v.optional(v.string()),
    sourceLabel: v.optional(v.string()),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_inventory", ["inventoryId", "createdAt"])
    .index("by_source", ["sourceId"])
    .index("by_org", ["orgId", "createdAt"]),

  // Plantillas de documentos (una fila por plantilla; antes vivían todas juntas
  // en organization_settings.blockTemplates como un solo string JSON).
  document_templates: defineTable({
    orgId: v.id("organizations"),
    name: v.string(),
    kind: v.union(
      v.literal("orden"),
      v.literal("cotizacion"),
      v.literal("venta"),
      v.literal("etiqueta"),
      v.literal("ticket"),
      v.literal("custom")
    ),
    blocks: v.string(), // JSON de bloques (configs heterogéneas por tipo de bloque)
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_org", ["orgId"]),

  // Ajustes de inventario: registro inmutable (solo insert) para auditoría.
  inventory_adjustments: defineTable({
    orgId: v.id("organizations"),
    number: v.number(), // secuencial por organización
    reason: v.string(),
    note: v.optional(v.string()),
    userId: v.id("users"),
    userName: v.string(),
    items: v.array(
      v.object({
        inventoryId: v.id("inventory"),
        name: v.string(),
        sku: v.optional(v.string()),
        code: v.string(),
        previousQuantity: v.number(),
        newQuantity: v.number(),
        delta: v.number(),
        costPrice: v.optional(v.number()),
      })
    ),
    totalDelta: v.number(),
    totalCostImpact: v.number(), // suma de delta * costPrice (valorización del ajuste)
    createdAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_number", ["orgId", "number"]),

  services: defineTable({
    orgId: v.id("organizations"),
    name: v.string(),
    description: v.optional(v.string()),
    billingType: v.union(v.literal("unit"), v.literal("hour")),
    salePrice: v.number(),
    costPrice: v.number(),
    searchText: v.optional(v.string()), // Texto normalizado (sin acentos) para el índice de búsqueda
    status: v.union(v.literal("Activo"), v.literal("Inactivo")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_and_status", ["orgId", "status"])
    .index("by_org_and_billingType", ["orgId", "billingType"])
    .searchIndex("search_name", {
      searchField: "name",
      filterFields: ["orgId"],
    })
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["orgId"],
    }),
  
  purchases: defineTable({
    orgId: v.id("organizations"),
    // IVA con el que se creó el documento
    taxRate: v.optional(v.number()),
    zeroTaxRate: v.optional(v.number()),
    number: v.optional(v.string()), // Número del documento del proveedor
    documentType: v.optional(
      v.union(v.literal("Factura"), v.literal("Nota de venta"), v.literal("Liquidación de compra"), v.literal("Otro")),
    ), // Sin valor = factura
    supplierId: v.id("clients"), // Client type="Proveedor"
    supplierName: v.string(),
    status: v.union(v.literal("Borrador"), v.literal("Recibida"), v.literal("Cancelada")),
    paymentStatus: v.union(v.literal("Pendiente"), v.literal("Parcial"), v.literal("Pagado")),
    receivedAt: v.optional(v.number()),
    issueDate: v.number(),
    dueDate: v.optional(v.number()), // Vencimiento: con plan de crédito, el de la próxima cuota sin pagar
    paymentTerms: v.optional(v.union(v.literal("Contado"), v.literal("Credito"))), // Sin valor = contado
    installments: v.optional(
      v.array(
        v.object({
          id: v.string(),
          dueDate: v.number(),
          amount: v.number(),
          method: v.union(v.literal("Efectivo"), v.literal("Tarjeta"), v.literal("Transferencia"), v.literal("Cheque")),
          bankId: v.optional(v.id("banks")),
          networkId: v.optional(v.id("payment_networks")),
        }),
      ),
    ),
    items: v.array(
      v.object({
        id: v.string(),
        inventoryId: v.optional(v.id("inventory")),
        code: v.optional(v.string()), // Código del proveedor (XML): pasa a ser el SKU si se crea el producto
        description: v.string(),
        quantity: v.number(),
        unitCost: v.number(),
        total: v.number(),
        vat: v.optional(v.union(v.literal("iva"), v.literal("cero"))), // Sin valor = IVA general
        // Avance de la pantalla de carga para una línea sin producto
        load: v.optional(v.object({ skip: v.optional(v.boolean()), service: v.optional(v.boolean()), name: v.optional(v.string()), salePrice: v.optional(v.number()), categoryId: v.optional(v.id("categories")) })),
      })
    ),
    loadPlan: v.optional(v.object({ margin: v.number() })),
    payments: v.optional(
      v.array(
        v.object({
          id: v.string(),
          amount: v.number(),
          method: v.union(
            v.literal("Efectivo"),
            v.literal("Tarjeta"),
            v.literal("Transferencia"),
            v.literal("Cheque")
          ),
          bankId: v.optional(v.id("banks")),
          networkId: v.optional(v.id("payment_networks")),
          date: v.number(),
          reference: v.optional(v.string()),
        })
      )
    ),
    // Datos del comprobante electrónico del SRI cuando la compra se importó desde un XML
    xmlInfo: v.optional(
      v.object({
        fileName: v.string(),
        accessKey: v.string(),
        authorization: v.string(),
        authorizedAt: v.string(),
        buyerRuc: v.string(),
        buyerName: v.string(),
        subtotal: v.number(),
        total: v.number(),
      }),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_and_issueDate", ["orgId", "issueDate"])
    .index("by_org_and_status_and_paymentStatus_and_dueDate", ["orgId", "status", "paymentStatus", "dueDate"])
    .index("by_supplier", ["supplierId"])
    .searchIndex("search_supplier_name", {
      searchField: "supplierName",
      filterFields: ["orgId"],
    }),

  // Taller de cada conexión del asistente (MCP): el cliente OAuth solo ve ese
  mcpWorkshops: defineTable({
    userId: v.id("users"),
    clientId: v.string(),
    orgId: v.id("organizations"),
  }).index("by_user_and_client", ["userId", "clientId"]),

  // Permisos del asistente que el propietario activa a propósito
  mcpSettings: defineTable({
    orgId: v.id("organizations"),
    invoicing: v.boolean(),
    money: v.optional(v.boolean()), // registrar cobros y gastos
  }).index("by_org", ["orgId"]),

  // Lo que el asistente acaba de crear: repetir la petición devuelve lo mismo en vez de duplicar (ver mcpWrite.ts)
  mcpRequests: defineTable({
    userId: v.id("users"),
    clientId: v.string(),
    key: v.string(),
    result: v.string(),
    at: v.number(),
  }).index("by_connection_and_key", ["userId", "clientId", "key"]),

  // Qué consultó o cambió el asistente, cuándo y con qué conexión (ver mcpLog.ts)
  mcpLog: defineTable({
    orgId: v.id("organizations"),
    userId: v.id("users"),
    tool: v.string(),
    ref: v.optional(v.string()), // documento o texto consultado
    at: v.number(),
  }).index("by_org_and_at", ["orgId", "at"]),
});
