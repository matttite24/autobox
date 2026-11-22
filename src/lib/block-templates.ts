export type TemplateKind = "orden" | "cotizacion" | "venta" | "etiqueta" | "ticket" | "custom";

export const KIND_LABELS: Record<TemplateKind, string> = {
  orden: "Orden de trabajo",
  cotizacion: "Cotización",
  venta: "Venta",
  etiqueta: "Etiqueta",
  ticket: "Ticket térmico",
  custom: "Libre",
};

export type BlockType =
  | "header"
  | "doc-meta"
  | "section"
  | "client"
  | "vehicle"
  | "diagnosis"
  | "items-table"
  | "payments-table"
  | "totals"
  | "billing"
  | "text"
  | "checklist"
  | "signature"
  | "vehicle-condition"
  | "separator"
  | "spacer"
  | "product-info"
  | "product-price"
  | "barcode"
  | "ticket-header"
  | "ticket-items"
  | "ticket-totals"
  | "ticket-footer";

export type HeaderConfig = {
  showOrgName: boolean;
  showFiscalName: boolean;
};

export type DocMetaConfig = {
  title: string;
  showNumber: boolean;
  showStatus: boolean;
  showCreatedAt: boolean;
  showUpdatedAt: boolean;
};

export type SectionConfig = {
  title: string;
  level: "h2" | "h3";
};

export type ClientConfig = {
  showName: boolean;
  showDocumentId: boolean;
  showPhone: boolean;
  showEmail: boolean;
  showCompany: boolean;
};

export type VehicleConfig = {
  showMake: boolean;
  showModel: boolean;
  showYear: boolean;
  showPlate: boolean;
  showColor: boolean;
  showVin: boolean;
  showMileage: boolean;
};

export type DiagnosisConfig = {
  showSymptoms: boolean;
  showInspection: boolean;
  showNextMileage: boolean;
};

export type ItemsTableConfig = {
  title: string;
  showType: boolean;
  display: "mixed" | "grouped";
};

export type PaymentsTableConfig = {
  title: string;
};

export type TotalsConfig = {
  title: string;
  showSubtotal: boolean;
  showIva: boolean;
  showTotal: boolean;
  showPaid: boolean;
  showBalance: boolean;
  leftContent: "none" | "text" | "signature";
  leftText: string;
  signatureLabel: string;
};

export type BillingConfig = {
  title: string;
  showStatus: boolean;
  showLabel: boolean;
  showInvoiceId: boolean;
};

export type TextConfig = {
  content: string;
  align: "left" | "center" | "right";
  size: "sm" | "md" | "lg";
};

export type SpacerConfig = {
  size: "sm" | "md" | "lg";
};

// --- Etiqueta blocks ---
export type ProductInfoConfig = {
  showName: boolean;
  showSku: boolean;
  showCode: boolean;
  showLocation: boolean;
  showCategory: boolean;
  showDescription: boolean;
};

export type ProductPriceConfig = {
  label: string;
  showCost: boolean;
  size: "sm" | "md" | "lg";
};

export type BarcodeConfig = {
  showSku: boolean;
  showCode: boolean;
  style: "box" | "lines";
};

// --- Ticket térmico blocks ---
export type TicketHeaderConfig = {
  showOrgName: boolean;
  showFiscalName: boolean;
  showDocNumber: boolean;
  showDate: boolean;
  align: "left" | "center";
};

export type TicketItemsConfig = {
  showType: boolean;
  compact: boolean;
};

export type TicketTotalsConfig = {
  showSubtotal: boolean;
  showIva: boolean;
  showTotal: boolean;
  showPaid: boolean;
  showBalance: boolean;
};

export type TicketFooterConfig = {
  content: string;
  showClientName: boolean;
  showThankYou: boolean;
};

export type ChecklistConfig = {
  title: string;
  style: "check" | "bullet" | "numbered";
  items: string[];
};

export type SignatureConfig = {
  title: string;
  slots: Array<{ label: string; name: string }>;
  showDate: boolean;
};

export type VehicleConditionConfig = {
  title: string;
  showFuelLevel: boolean;
  showExteriorDamage: boolean;
  showInteriorDamage: boolean;
  showTires: boolean;
  showMileageOut: boolean;
  showObservations: boolean;
};

export type BlockConfigMap = {
  header: HeaderConfig;
  "doc-meta": DocMetaConfig;
  section: SectionConfig;
  client: ClientConfig;
  vehicle: VehicleConfig;
  diagnosis: DiagnosisConfig;
  "items-table": ItemsTableConfig;
  "payments-table": PaymentsTableConfig;
  totals: TotalsConfig;
  billing: BillingConfig;
  text: TextConfig;
  checklist: ChecklistConfig;
  signature: SignatureConfig;
  "vehicle-condition": VehicleConditionConfig;
  separator: Record<string, never>;
  spacer: SpacerConfig;
  "product-info": ProductInfoConfig;
  "product-price": ProductPriceConfig;
  barcode: BarcodeConfig;
  "ticket-header": TicketHeaderConfig;
  "ticket-items": TicketItemsConfig;
  "ticket-totals": TicketTotalsConfig;
  "ticket-footer": TicketFooterConfig;
};

export type Block<T extends BlockType = BlockType> = {
  id: string;
  type: T;
  config: BlockConfigMap[T];
};

export type AnyBlock = { [K in BlockType]: Block<K> }[BlockType];

export type BlockTemplate = {
  id: string;
  name: string;
  kind: TemplateKind;
  blocks: AnyBlock[];
};

export const BLOCK_META: Record<BlockType, { label: string; description: string; availableFor: TemplateKind[] | "all" }> = {
  header: {
    label: "Encabezado",
    description: "Nombre del negocio y razón social",
    availableFor: "all",
  },
  "doc-meta": {
    label: "Info del documento",
    description: "Número, estado, fecha y actualización",
    availableFor: "all",
  },
  section: {
    label: "Título de sección",
    description: "Encabezado H2 o H3 como separador visual",
    availableFor: "all",
  },
  client: {
    label: "Cliente",
    description: "Datos del cliente: nombre, documento, teléfono...",
    availableFor: "all",
  },
  vehicle: {
    label: "Vehículo",
    description: "Marca, modelo, placa, VIN y más",
    availableFor: ["orden", "cotizacion"],
  },
  diagnosis: {
    label: "Diagnóstico / Descripción",
    description: "Síntomas reportados e inspección",
    availableFor: ["orden", "cotizacion"],
  },
  "items-table": {
    label: "Tabla de ítems",
    description: "Lista completa de productos y servicios",
    availableFor: "all",
  },
  "payments-table": {
    label: "Tabla de pagos",
    description: "Pagos registrados con método y referencia",
    availableFor: "all",
  },
  totals: {
    label: "Totales",
    description: "Subtotal, IVA, total, pagado y saldo",
    availableFor: "all",
  },
  billing: {
    label: "Facturación",
    description: "Estado fiscal e ID de factura",
    availableFor: "all",
  },
  text: {
    label: "Texto libre",
    description: "Párrafo personalizado con soporte de variables",
    availableFor: "all",
  },
  checklist: {
    label: "Lista de verificación",
    description: "Ítems con casillas para marcar",
    availableFor: "all",
  },
  signature: {
    label: "Firmas",
    description: "Campos de firma para actas y entregas",
    availableFor: "all",
  },
  "vehicle-condition": {
    label: "Estado del vehículo",
    description: "Condición al ingreso o egreso",
    availableFor: ["orden", "cotizacion"],
  },
  separator: {
    label: "Separador",
    description: "Línea horizontal entre secciones",
    availableFor: "all",
  },
  spacer: {
    label: "Espacio",
    description: "Espacio en blanco vertical",
    availableFor: "all",
  },
  "product-info": {
    label: "Datos del producto",
    description: "Nombre, SKU, código y ubicación",
    availableFor: ["etiqueta"],
  },
  "product-price": {
    label: "Precio",
    description: "Precio de venta destacado",
    availableFor: ["etiqueta"],
  },
  barcode: {
    label: "Código de barras",
    description: "Representación visual del código del producto",
    availableFor: ["etiqueta"],
  },
  "ticket-header": {
    label: "Encabezado de ticket",
    description: "Nombre, número de documento y fecha en formato compacto",
    availableFor: ["ticket"],
  },
  "ticket-items": {
    label: "Ítems del ticket",
    description: "Lista de productos/servicios en formato térmico",
    availableFor: ["ticket"],
  },
  "ticket-totals": {
    label: "Totales del ticket",
    description: "Subtotal, IVA, total y pagado en formato compacto",
    availableFor: ["ticket"],
  },
  "ticket-footer": {
    label: "Pie del ticket",
    description: "Mensaje de agradecimiento y datos del cliente",
    availableFor: ["ticket"],
  },
};

export const DEFAULT_CONFIGS: BlockConfigMap = {
  header: { showOrgName: true, showFiscalName: true },
  "doc-meta": { title: "", showNumber: true, showStatus: true, showCreatedAt: true, showUpdatedAt: false },
  section: { title: "Sección", level: "h2" },
  client: { showName: true, showDocumentId: true, showPhone: true, showEmail: false, showCompany: false },
  vehicle: { showMake: true, showModel: true, showYear: true, showPlate: true, showColor: false, showVin: false, showMileage: true },
  diagnosis: { showSymptoms: true, showInspection: true, showNextMileage: true },
  "items-table": { title: "Ítems", showType: true, display: "mixed" },
  "payments-table": { title: "Pagos" },
  totals: { title: "Totales", showSubtotal: true, showIva: true, showTotal: true, showPaid: true, showBalance: true, leftContent: "none", leftText: "", signatureLabel: "Recibido conforme" },
  billing: { title: "Facturación", showStatus: true, showLabel: true, showInvoiceId: false },
  text: { content: "", align: "left", size: "md" },
  checklist: {
    title: "",
    style: "check",
    items: ["Revisión de frenos", "Nivel de aceite", "Luces", "Neumáticos", "Batería"],
  },
  signature: {
    title: "",
    slots: [
      { label: "Cliente", name: "" },
      { label: "Técnico responsable", name: "" },
    ],
    showDate: true,
  },
  "vehicle-condition": {
    title: "Estado del vehículo",
    showFuelLevel: true,
    showExteriorDamage: true,
    showInteriorDamage: true,
    showTires: true,
    showMileageOut: false,
    showObservations: true,
  },
  separator: {},
  spacer: { size: "md" },
  "product-info": { showName: true, showSku: true, showCode: true, showLocation: true, showCategory: false, showDescription: false },
  "product-price": { label: "Precio", showCost: false, size: "lg" },
  barcode: { showSku: true, showCode: true, style: "lines" },
  "ticket-header": { showOrgName: true, showFiscalName: false, showDocNumber: true, showDate: true, align: "center" },
  "ticket-items": { showType: false, compact: true },
  "ticket-totals": { showSubtotal: true, showIva: true, showTotal: true, showPaid: true, showBalance: true },
  "ticket-footer": { content: "Gracias por su compra", showClientName: true, showThankYou: true },
};

function makeId() {
  return `blk-${Math.random().toString(36).slice(2, 9)}`;
}

export function makeBlock<T extends BlockType>(type: T, override?: Partial<BlockConfigMap[T]>): Block<T> {
  return {
    id: makeId(),
    type,
    config: { ...DEFAULT_CONFIGS[type], ...override } as BlockConfigMap[T],
  };
}

// Shared CSS applied both in the preview and in the print page.
// Keep this in sync with imprimir/page.tsx styles.
export const DOC_SHARED_CSS = `
  * { box-sizing: border-box; }
  .doc-shell {
    max-width: 210mm;
    margin: 0 auto;
    background: white;
    box-shadow: 0 8px 30px rgba(0,0,0,0.08);
    border-radius: 2px;
    overflow: hidden;
  }
  .doc-template { overflow: hidden; }
`;

// Default block templates

export function defaultOrderBlocks(): AnyBlock[] {
  return [
    makeBlock("header"),
    makeBlock("separator"),
    makeBlock("doc-meta", { showNumber: true, showStatus: true, showCreatedAt: true, showUpdatedAt: true }),
    makeBlock("separator"),
    makeBlock("section", { title: "Cliente y vehículo", level: "h2" }),
    makeBlock("client", { showName: true, showDocumentId: true, showPhone: true, showEmail: true, showCompany: false }),
    makeBlock("vehicle", { showMake: true, showModel: true, showYear: true, showPlate: true, showColor: true, showVin: true, showMileage: true }),
    makeBlock("section", { title: "Diagnóstico", level: "h2" }),
    makeBlock("diagnosis"),
    makeBlock("section", { title: "Ítems", level: "h2" }),
    makeBlock("items-table"),
    makeBlock("section", { title: "Pagos", level: "h2" }),
    makeBlock("payments-table"),
    makeBlock("section", { title: "Totales", level: "h2" }),
    makeBlock("totals"),
    makeBlock("section", { title: "Facturación", level: "h2" }),
    makeBlock("billing"),
  ];
}

export function defaultSaleBlocks(): AnyBlock[] {
  return [
    makeBlock("header"),
    makeBlock("separator"),
    makeBlock("doc-meta", { showNumber: true, showStatus: true, showCreatedAt: true, showUpdatedAt: true }),
    makeBlock("separator"),
    makeBlock("section", { title: "Cliente", level: "h2" }),
    makeBlock("client", { showName: true, showDocumentId: true, showPhone: true, showEmail: true, showCompany: true }),
    makeBlock("section", { title: "Ítems", level: "h2" }),
    makeBlock("items-table"),
    makeBlock("section", { title: "Pagos", level: "h2" }),
    makeBlock("payments-table"),
    makeBlock("section", { title: "Totales", level: "h2" }),
    makeBlock("totals"),
    makeBlock("section", { title: "Facturación", level: "h2" }),
    makeBlock("billing"),
  ];
}

export function defaultLabelBlocks(): AnyBlock[] {
  return [
    makeBlock("header"),
    makeBlock("separator"),
    makeBlock("product-info", { showName: true, showSku: true, showCode: true, showLocation: true, showCategory: false, showDescription: false }),
    makeBlock("separator"),
    makeBlock("product-price", { label: "Precio", showCost: false, size: "lg" }),
    makeBlock("barcode", { showSku: true, showCode: false, style: "lines" }),
  ];
}

export function defaultTicketBlocks(): AnyBlock[] {
  return [
    makeBlock("ticket-header", { showOrgName: true, showFiscalName: false, showDocNumber: true, showDate: true, align: "center" }),
    makeBlock("ticket-items", { showType: false, compact: true }),
    makeBlock("ticket-totals", { showSubtotal: true, showIva: true, showTotal: true, showPaid: true, showBalance: true }),
    makeBlock("ticket-footer", { content: "Gracias por su compra", showClientName: true, showThankYou: true }),
  ];
}

export function defaultCotizacionBlocks(): AnyBlock[] {
  return [
    makeBlock("header"),
    makeBlock("separator"),
    makeBlock("doc-meta", { title: "Cotización / Proforma", showNumber: true, showStatus: false, showCreatedAt: true, showUpdatedAt: false }),
    makeBlock("separator"),
    makeBlock("section", { title: "Cliente y vehículo", level: "h2" }),
    makeBlock("client", { showName: true, showDocumentId: true, showPhone: true, showEmail: true, showCompany: false }),
    makeBlock("vehicle", { showMake: true, showModel: true, showYear: true, showPlate: true, showColor: false, showVin: false, showMileage: false }),
    makeBlock("section", { title: "Descripción del trabajo", level: "h2" }),
    makeBlock("diagnosis", { showSymptoms: true, showInspection: true, showNextMileage: false }),
    makeBlock("section", { title: "Ítems", level: "h2" }),
    makeBlock("items-table", { title: "Ítems", showType: true, display: "mixed" }),
    makeBlock("section", { title: "Totales", level: "h2" }),
    makeBlock("totals", { title: "Totales", showSubtotal: true, showIva: true, showTotal: true, showPaid: false, showBalance: false, leftContent: "text", leftText: "Este documento es una cotización referencial.\nLos precios pueden variar según disponibilidad.", signatureLabel: "" }),
    makeBlock("separator"),
    makeBlock("text", { content: "Cotización válida por 15 días a partir de la fecha de emisión.", align: "center", size: "sm" }),
  ];
}

export function defaultBlockTemplates(): BlockTemplate[] {
  return [
    { id: "default-order", name: "Orden por defecto", kind: "orden", blocks: defaultOrderBlocks() },
    { id: "default-cotizacion", name: "Cotización / Proforma", kind: "cotizacion", blocks: defaultCotizacionBlocks() },
    { id: "default-sale", name: "Venta por defecto", kind: "venta", blocks: defaultSaleBlocks() },
    { id: "default-label", name: "Etiqueta de producto", kind: "etiqueta", blocks: defaultLabelBlocks() },
    { id: "default-ticket", name: "Ticket térmico", kind: "ticket", blocks: defaultTicketBlocks() },
  ];
}

const DEFAULT_BLOCKS_BY_KIND: Record<TemplateKind, () => AnyBlock[]> = {
  orden: defaultOrderBlocks,
  cotizacion: defaultCotizacionBlocks,
  venta: defaultSaleBlocks,
  etiqueta: defaultLabelBlocks,
  ticket: defaultTicketBlocks,
  custom: () => [],
};

export function defaultBlocksForKind(kind: TemplateKind): AnyBlock[] {
  return DEFAULT_BLOCKS_BY_KIND[kind]();
}

// Shape of a document_templates row as returned by api.templates.list.
export type TemplateDoc = {
  _id: string;
  name: string;
  kind: TemplateKind;
  blocks: string;
  updatedAt: number;
};

// Valida bloques crudos (JSON almacenado): descarta tipos desconocidos y
// completa configs incompletas con los defaults del bloque, para que una
// plantilla vieja degrade con gracia en vez de renderizar rota.
export function sanitizeBlocks(raw: unknown): AnyBlock[] {
  if (!Array.isArray(raw)) return [];
  const result: AnyBlock[] = [];
  for (const b of raw) {
    if (!b || typeof b !== "object") continue;
    const { id, type, config } = b as { id?: unknown; type?: unknown; config?: unknown };
    if (typeof type !== "string" || !(type in DEFAULT_CONFIGS)) continue;
    const t = type as BlockType;
    result.push({
      id: typeof id === "string" ? id : makeId(),
      type: t,
      config: { ...DEFAULT_CONFIGS[t], ...(config && typeof config === "object" ? config : {}) },
    } as AnyBlock);
  }
  return result;
}

export function templateFromDoc(doc: TemplateDoc): BlockTemplate {
  let parsed: unknown = [];
  try {
    parsed = JSON.parse(doc.blocks);
  } catch {
    // plantilla corrupta → sin bloques
  }
  return { id: doc._id, name: doc.name, kind: doc.kind, blocks: sanitizeBlocks(parsed) };
}

// Shared resolution: use saved org block templates if present, otherwise fall
// back to the defaults. Kept here so print-template-button.tsx and
// imprimir/page.tsx never diverge on how templates are resolved.
export function resolveTemplates(blockTemplates: BlockTemplate[] | undefined | null): BlockTemplate[] {
  if (blockTemplates && blockTemplates.length > 0) return blockTemplates;
  return defaultBlockTemplates();
}

// CSS para impresión de ticket térmico (80mm) — solo B&N
export const TICKET_PRINT_CSS = [
  "@page { size: 80mm auto; margin: 3mm 4mm; }",
  "* { box-sizing: border-box; }",
  "body { margin: 0; font-family: 'Courier New', Courier, monospace; font-size: 10px; color: #000; background: #fff; }",
  "* { color: #000 !important; background: transparent !important; border-color: #000 !important; }",
].join("\n");

// CSS para impresión de etiquetas — solo B&N
export const LABEL_PRINT_CSS = [
  "@page { size: 62mm 29mm; margin: 1mm; }",
  "* { box-sizing: border-box; color: #000 !important; background: transparent !important; }",
  "body { margin: 0; font-family: system-ui, sans-serif; background: #fff; }",
].join("\n");
