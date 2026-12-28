export const EXPENSE_CATEGORIES = ["Vivienda", "Alimentación", "Transporte", "Combustible", "Otros"] as const;
/** DNA: documento no autorizado, para los gastos sin factura. */
export const EXPENSE_DOCUMENTS = ["Factura", "Nota de venta", "DNA"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type ExpenseDocument = (typeof EXPENSE_DOCUMENTS)[number];
