import { convexAuth } from "@convex-dev/auth/server";
import { normalizeEmail } from "./lib/invitations";
import { Password } from "@convex-dev/auth/providers/Password";
import { hashPassword, isPbkdf2Hash, verifyPassword } from "./lib/passwordHash";

type Crypto = { hashSecret: (secret: string) => Promise<string>; verifySecret: (secret: string, hash: string) => Promise<boolean> };
// El verificador original solo se usa para contraseñas guardadas antes de cambiar a PBKDF2
const legacy = (Password() as unknown as { options: { crypto: Crypto } }).options.crypto;

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password({
      // El correo se guarda en minúsculas para que coincida con las invitaciones
      profile(params) {
        const email = normalizeEmail(String(params.email ?? ""));
        const name = typeof params.name === "string" ? params.name.trim().slice(0, 80) : "";
        const data: Record<string, string> & { email: string } = { email };
        if (name) data.name = name;
        return data;
      },
      crypto: {
        hashSecret: hashPassword,
        verifySecret: (secret, hash) => (isPbkdf2Hash(hash) ? verifyPassword(secret, hash) : legacy.verifySecret(secret, hash)),
      },
    }),
  ],
});
