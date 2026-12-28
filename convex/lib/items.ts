import { ConvexError, v, type Infer } from "convex/values";
import * as money from "./money";
import { roundQty } from "./units";

/**
 * Los ítems de órdenes y ventas se cambian de uno en uno. Enviar la lista entera hacía que, con dos personas
 * a la vez, la segunda borrara lo que acababa de añadir la primera.
 */
const vat = v.union(v.literal("iva"), v.literal("cero"));
const itemFields = {
  id: v.string(),
  type: v.union(v.literal("part"), v.literal("labor"), v.literal("service")),
  description: v.string(),
  quantity: v.number(),
  unitPrice: v.number(),
  inventoryId: v.optional(v.id("inventory")),
  lotId: v.optional(v.id("inventory_lots")),
  // Solo ventas: «cero» = IVA 0 %
  vat: v.optional(vat),
};
const lineValidator = v.object(itemFields);
export type Line = Infer<typeof lineValidator> & { total: number };

export const itemChange = v.union(
  // `merge`: si el mismo producto o servicio ya está, suma la cantidad a esa línea
  v.object({ op: v.literal("add"), item: lineValidator, merge: v.optional(v.boolean()) }),
  v.object({
    op: v.literal("update"),
    id: v.string(),
    description: v.optional(v.string()),
    quantity: v.optional(v.number()),
    unitPrice: v.optional(v.number()),
    vat: v.optional(vat),
    // `null` vuelve al lote automático
    lotId: v.optional(v.union(v.id("inventory_lots"), v.null())),
  }),
  v.object({ op: v.literal("increment"), id: v.string(), delta: v.number() }),
  v.object({ op: v.literal("remove"), id: v.string() }),
);
export type ItemChange = Infer<typeof itemChange>;

const GONE = "Ese ítem ya no está en el documento: alguien lo quitó.";

function checked(line: Omit<Line, "total">): Line {
  const quantity = roundQty(line.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) throw new ConvexError(`Cantidad inválida en "${line.description}".`);
  if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) throw new ConvexError(`Precio inválido en "${line.description}".`);
  // El total siempre se calcula en el servidor
  return { ...line, quantity, unitPrice: money.round(line.unitPrice), total: money.mul(line.unitPrice, quantity) };
}

export function applyItemChange(items: Line[], change: ItemChange): Line[] {
  const replace = (next: Line) => items.map((item) => (item.id === next.id ? next : item));

  if (change.op === "remove") return items.filter((item) => item.id !== change.id);

  if (change.op === "add") {
    const { item } = change;
    // Un reintento del mismo envío no duplica la línea
    if (items.some((other) => other.id === item.id)) return items;
    const same = change.merge
      ? items.find((other) =>
          item.inventoryId
            ? other.type === "part" && other.inventoryId === item.inventoryId
            : other.type !== "part" && !other.inventoryId && other.description === item.description,
        )
      : undefined;
    return same ? replace(checked({ ...same, quantity: same.quantity + item.quantity })) : [...items, checked(item)];
  }

  const current = items.find((item) => item.id === change.id);
  if (!current) throw new ConvexError(GONE);

  if (change.op === "increment") {
    const quantity = roundQty(current.quantity + change.delta);
    return quantity <= 0 ? items.filter((item) => item.id !== change.id) : replace(checked({ ...current, quantity }));
  }

  return replace(
    checked({
      ...current,
      description: change.description ?? current.description,
      quantity: change.quantity ?? current.quantity,
      unitPrice: change.unitPrice ?? current.unitPrice,
      ...(change.vat ? { vat: change.vat } : {}),
      lotId: change.lotId === undefined ? current.lotId : (change.lotId ?? undefined),
    }),
  );
}
