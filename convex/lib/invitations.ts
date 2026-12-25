/** Forma en que se guardan y comparan los correos (cuentas e invitaciones). */
export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export const INVITATION_DAYS = 7;

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Clave del enlace de invitación: 32 bytes al azar. */
export const newInvitationToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));

/** En la base solo queda la huella: con ella no se puede reconstruir el enlace. */
export async function hashInvitationToken(token: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));
}
