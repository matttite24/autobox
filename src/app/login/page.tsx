"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { LockIcon, MailIcon, UserIcon, EyeIcon, EyeOffIcon } from "@/components/icons";
import { AuthShell } from "@/components/auth/auth-shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";

type Mode = "login" | "register";

const MIN_PASSWORD = 8;

function LoginPage() {
  const { signIn } = useAuthActions();
  const router = useRouter();
  const invitation = useSearchParams().get("invitacion");
  const connection = useSearchParams().get("conectar");
  const back = invitation
    ? `/invitacion?token=${encodeURIComponent(invitation)}`
    : connection
      ? `/conectar?request=${encodeURIComponent(connection)}`
      : null;

  const [mode, setMode] = useState<Mode>(invitation ? "register" : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [forgot, setForgot] = useState(false);

  const isRegister = mode === "register";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (isRegister && password.length < MIN_PASSWORD) {
      setError(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`);
      return;
    }
    setSending(true);
    const credentials = { email: email.trim().toLowerCase(), password };
    try {
      if (isRegister) {
        await signIn("password", { ...credentials, name: name.trim(), flow: "signUp" });
        router.push(back ?? "/onboarding");
      } else {
        await signIn("password", { ...credentials, flow: "signIn" });
        router.push(back ?? "/inicio");
      }
    } catch {
      // En producción Convex no envía el motivo al navegador: el mensaje cubre los casos posibles
      setError(
        isRegister
          ? "No se pudo crear. ¿Ya tienes cuenta con este correo?"
          : "Correo o contraseña incorrectos.",
      );
      setSending(false);
    }
  };

  return (
    <AuthShell>
      <div className="space-y-4">
        <h1 className="text-xl font-semibold tracking-tight">{isRegister ? "Crear cuenta" : "Iniciar sesión"}</h1>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <Alert variant="error">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {isRegister && (
            <div className="space-y-2">
              <Label htmlFor="name">Tu nombre</Label>
              <InputGroup>
                <Input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
                <InputGroupAddon>
                  <UserIcon aria-hidden="true" />
                </InputGroupAddon>
              </InputGroup>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="email">Correo</Label>
            <InputGroup>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <InputGroupAddon>
                <MailIcon aria-hidden="true" />
              </InputGroupAddon>
            </InputGroup>
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Contraseña</Label>
            <InputGroup>
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete={isRegister ? "new-password" : "current-password"}
                placeholder={isRegister ? `Mínimo ${MIN_PASSWORD} caracteres` : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <InputGroupAddon>
                <LockIcon aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupAddon align="inline-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                </Button>
              </InputGroupAddon>
            </InputGroup>
          </div>

          {!isRegister && (
            <div className="space-y-1">
              <button
                type="button"
                aria-expanded={forgot}
                className="text-xs text-muted-foreground underline-offset-4 hover:underline"
                onClick={() => setForgot((value) => !value)}
              >
                ¿Olvidaste tu contraseña?
              </button>
              {forgot && <p className="text-xs">Pide al propietario de tu taller que la restablezca.</p>}
            </div>
          )}

          <Button type="submit" size="lg" className="w-full" loading={sending}>
            {isRegister ? "Crear cuenta" : "Entrar"}
          </Button>
        </form>

        <p className="text-sm text-muted-foreground">
          {isRegister ? "¿Ya tienes cuenta?" : "¿No tienes cuenta?"}{" "}
          <button
            type="button"
            disabled={sending}
            className="font-medium text-foreground underline-offset-4 hover:underline"
            onClick={() => {
              setMode(isRegister ? "login" : "register");
              setError("");
            }}
          >
            {isRegister ? "Iniciar sesión" : "Crear cuenta"}
          </button>
        </p>
      </div>
    </AuthShell>
  );
}

export default function LoginPageWrapper() {
  return (
    <Suspense>
      <LoginPage />
    </Suspense>
  );
}
