import { expect, test } from "vitest";
import { applyItemChange, type Line } from "./items";

test("las cantidades admiten decimales sin arrastrar errores de coma flotante", () => {
  const oil: Line = { id: "a", type: "part", description: "Aceite", quantity: 1.5, unitPrice: 8, total: 12 };
  const [added] = applyItemChange([], { op: "add", item: oil });
  expect(added).toMatchObject({ quantity: 1.5, total: 12 });
  const [merged] = applyItemChange([{ ...oil, quantity: 0.1 }], { op: "increment", id: "a", delta: 0.2 });
  expect(merged.quantity).toBe(0.3);
});
