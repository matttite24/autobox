import { expect, test } from "vitest";
import { isExpenseLine } from "./lib/purchaseTax";

test("los trabajos de terceros no entran al inventario; los productos parecidos sí", () => {
  for (const text of ["Rectificación de motor", "Torno de discos", "Soldadura de escape", "Servicio de rectificación", "Flete"]) expect(isExpenseLine(text), text).toBe(true);
  for (const text of ["Soldadura 6011", "Tornillo de rueda", "Kit de reparación de cáliper", "Filtro de aceite"]) expect(isExpenseLine(text), text).toBe(false);
});
