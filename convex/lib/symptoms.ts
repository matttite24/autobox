/**
 * Motivos de ingreso: un texto con un motivo por línea; las marcas guardan el número de línea.
 * Un motivo anulado no aplica: se conserva, pero no cuenta como pendiente ni se imprime.
 */
type Source = {
  symptoms?: string;
  issue?: string;
  symptomsChecked?: number[];
  symptomsVoided?: number[];
};

const textOf = (line: string) => line.trim().replace(/^-/, "").trim();

export function listSymptoms(order: Source) {
  const voided = new Set(order.symptomsVoided ?? []);
  const checked = new Set(order.symptomsChecked ?? []);
  return (order.symptoms || order.issue || "")
    .split("\n")
    .map((line, index) => ({ index, text: textOf(line), voided: voided.has(index), checked: checked.has(index) && !voided.has(index) }))
    .filter((symptom) => symptom.text);
}

/** El texto sin los motivos anulados (para imprimir). */
export function activeSymptomsText(order: Source): string {
  const voided = new Set(order.symptomsVoided ?? []);
  return (order.symptoms || order.issue || "")
    .split("\n")
    .filter((_, index) => !voided.has(index))
    .join("\n")
    .trim();
}

/** Al editar la lista, cada marca sigue a su motivo aunque cambie de línea. */
export function remapMarks(before: string, after: string, marks: number[]): number[] {
  const oldLines = before.split("\n").map(textOf);
  const newLines = after.split("\n").map(textOf);
  const taken = new Set<number>();
  for (const mark of marks) {
    const text = oldLines[mark];
    if (!text) continue;
    const next = newLines.findIndex((line, index) => line === text && !taken.has(index));
    if (next >= 0) taken.add(next);
  }
  return [...taken].sort((a, b) => a - b);
}
