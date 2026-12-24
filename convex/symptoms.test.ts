import { expect, test } from "vitest";
import { activeSymptomsText, listSymptoms, remapMarks } from "./lib/symptoms";

test("un motivo anulado no cuenta como completado ni se imprime", () => {
  const order = { symptoms: "- ruido\n- aceite\n- luces", symptomsChecked: [0, 1], symptomsVoided: [1] };
  expect(listSymptoms(order).map((s) => [s.text, s.checked, s.voided])).toEqual([
    ["ruido", true, false],
    ["aceite", false, true],
    ["luces", false, false],
  ]);
  expect(activeSymptomsText(order)).toBe("- ruido\n- luces");
});

test("las marcas siguen a su motivo al quitar una línea", () => {
  expect(remapMarks("- ruido\n- aceite\n- luces", "- aceite\n- luces", [0, 2])).toEqual([1]);
});
