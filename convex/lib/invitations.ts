/** Forma en que se guardan y comparan los correos (cuentas e invitaciones). */
export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}
