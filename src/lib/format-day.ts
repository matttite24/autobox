/** Fechas de Caja y Bancos, con el día de la semana: se ubican mejor que solo con el número. */
const DAY = { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" } as const;

/** "lun, 28/12/2026" */
export const formatDay = (at: number | Date) => new Date(at).toLocaleDateString("es-EC", DAY);

/** "lun, 28/12/2026, 11:30" */
export const formatDayTime = (at: number | Date) => new Date(at).toLocaleString("es-EC", { ...DAY, hour: "2-digit", minute: "2-digit" });

/** Hoy como "yyyy-MM-dd" en Ecuador, aunque el equipo tenga otra zona horaria. */
export const todayKey = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });
