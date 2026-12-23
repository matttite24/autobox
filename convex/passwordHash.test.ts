import { expect, test } from "vitest";
import { hashPassword, verifyPassword } from "./lib/passwordHash";

test("la contraseña correcta se acepta y otra no; cada hash usa su propia sal", async () => {
  const [a, b] = [await hashPassword("secreta-123"), await hashPassword("secreta-123")];
  expect(a).not.toBe(b);
  expect(await verifyPassword("secreta-123", a)).toBe(true);
  expect(await verifyPassword("secreta-124", a)).toBe(false);
});
