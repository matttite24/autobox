import { describe, expect, test } from "vitest";
import * as money from "./lib/money";

describe("formato de números", () => {
  test("punto para decimales y coma para miles", () => {
    expect([money.format(1234567.5), money.formatPlain(1200)]).toEqual(["$1,234,567.50", "1,200.00"]);
  });

  test("al leer, la coma de miles no se toma como decimal", () => {
    expect(["1,200", "12,500,000", "$ 1,200.50"].map(money.parse)).toEqual([1200, 12500000, 1200.5]);
    // Quien escribe la coma como decimal se sigue entendiendo
    expect(["12,50", "0,125", "12,5"].map(money.parse)).toEqual([12.5, 0.13, 12.5]);
  });
});
