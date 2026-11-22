/** Tipos de documento con los que un proveedor respalda una compra. */
export const DOCUMENT_TYPES = ["Factura", "Nota de venta", "Liquidación de compra", "Otro"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** «Factura 001-001-000123», o «Factura S/N» si aún no tiene número. Las compras anteriores sin tipo eran facturas. */
export const documentLabel = (type: string | undefined, number: string | undefined) => `${type ?? "Factura"} ${number || "S/N"}`;
