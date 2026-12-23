/** Ecuador está en UTC−5 todo el año; el servidor de Convex trabaja en UTC. */
const OFFSET = 5 * 60 * 60 * 1000;

/** Instante en que empieza en Ecuador el día que contiene `at`. */
export function ecuadorDayStart(at: number) {
  const local = new Date(at - OFFSET);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + OFFSET;
}
