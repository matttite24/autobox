/**
 * Cifrado de contraseñas con PBKDF2 nativo. El Scrypt que trae Convex Auth está escrito en JavaScript y en Convex
 * supera el límite de 1 s de una mutación, así que no se podían crear cuentas.
 * Formato guardado: pbkdf2$<iteraciones>$<sal>$<hash>.
 */
const PREFIX = "pbkdf2";
const ITERATIONS = 600_000;

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) => new Uint8Array((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  return toHex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256)));
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${PREFIX}$${ITERATIONS}$${toHex(salt)}$${await derive(password, salt, ITERATIONS)}`;
}

export const isPbkdf2Hash = (stored: string) => stored.startsWith(`${PREFIX}$`);

export async function verifyPassword(password: string, stored: string) {
  const [prefix, iterations, salt, expected] = stored.split("$");
  if (prefix !== PREFIX || !expected) return false;
  const actual = await derive(password, fromHex(salt), Number(iterations));
  // Comparación en tiempo constante
  let diff = actual.length ^ expected.length;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
