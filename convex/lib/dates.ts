/** Ecuador está en UTC−5 todo el año; el servidor de Convex trabaja en UTC. */
const OFFSET = 5 * 60 * 60 * 1000;

/** Instante en que empieza en Ecuador el día que contiene `at`. */
export function ecuadorDayStart(at: number) {
  const local = new Date(at - OFFSET);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + OFFSET;
}

/** La caja es de un día: la abierta antes de hoy (en Ecuador) debe cerrarse antes de mover más efectivo. */
export function isStaleCash(openedAt: number, now = Date.now()) {
  return openedAt < ecuadorDayStart(now);
}
