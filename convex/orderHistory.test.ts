import { expect, test } from "vitest";
import { itemChanges, reasonChanges } from "./lib/orderLog";

const item = { id: "a", type: "part" as const, description: "Filtro", quantity: 1, unitPrice: 5, total: 5 };

test("anota ítems agregados, quitados y cambios de cantidad y precio", () => {
  const texts = itemChanges(
    [item, { ...item, id: "b", description: "Aceite" }],
    [{ ...item, quantity: 2, unitPrice: 6, total: 12 }, { ...item, id: "c", description: "Bujía" }],
  ).map((entry) => entry.text);
  expect(texts).toEqual([
    "Filtro: cantidad 1 → 2",
    "Filtro: precio $5.00 → $6.00",
    "Se agregó 1 × Bujía a $5.00",
    "Se quitó 1 × Aceite",
  ]);
});

test("anota motivos agregados y quitados", () => {
  expect(reasonChanges("- ruido\n- aceite", "- aceite\n- luces").map((e) => e.text)).toEqual(["Motivo agregado: luces", "Motivo quitado: ruido"]);
});
