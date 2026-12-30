import { BrandMark } from "@/components/brand-mark";
import { ClaudeLogo } from "@/components/auth/claude-logo";
import { ArrowLeftRightIcon, CheckIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select-field";

/** Quién pide la conexión: solo se presenta como Claude si la respuesta vuelve a Claude. */
export function connectionApp(request: { clientName?: string; redirectUri?: string } | null | undefined) {
  const host = request?.redirectUri ? new URL(request.redirectUri).host : "";
  const isClaude = host === "claude.ai" || host === "claude.com";
  return { host, isClaude, name: isClaude ? "Claude" : (request?.clientName ?? "Una aplicación") };
}

export type ConnectionApp = ReturnType<typeof connectionApp>;

/** Autobox y la aplicación que se conecta, uno junto al otro. */
export function ConnectHeader({ app }: { app: ConnectionApp }) {
  return (
    <div className="space-y-4 text-center">
      <div className="flex items-center justify-center gap-3">
        <BrandMark className="size-16" />
        <ArrowLeftRightIcon className="size-5 text-muted-foreground" aria-hidden="true" />
        <span className="flex size-14 items-center justify-center rounded-2xl border bg-background text-lg font-semibold">
          {app.isClaude ? <ClaudeLogo className="size-8" /> : app.name.slice(0, 1).toUpperCase()}
        </span>
      </div>
      <h1 className="text-xl font-semibold tracking-tight break-words">Conectar {app.name} con Autobox</h1>
    </div>
  );
}

/** Formulario de autorización, con la sesión ya iniciada. */
export function ConnectForm<T extends string>({
  app,
  canWrite,
  email,
  workshops,
  workshopId,
  busy,
  onWorkshop,
  onDecide,
  onSwitchAccount,
}: {
  app: ConnectionApp;
  /** La aplicación pide crear y cambiar, además de consultar. */
  canWrite: boolean;
  email?: string;
  /** Talleres que la persona puede conectar: donde es propietaria o administradora. */
  workshops: { id: T; name: string }[];
  workshopId: T | null;
  busy: "allow" | "deny" | null;
  onWorkshop: (id: T) => void;
  onDecide: (approve: boolean) => void;
  onSwitchAccount: () => void;
}) {
  return (
    <div className="space-y-5">
      {workshops.length === 0 ? (
        <p className="text-sm">Solo el propietario o un administrador de un taller puede conectar el asistente.</p>
      ) : workshops.length === 1 ? (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Taller</p>
          <p className="font-semibold break-words">{workshops[0].name}</p>
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="org">¿Qué taller quieres conectar?</Label>
          <SelectField
            id="org"
            className="w-full"
            value={workshopId ?? workshops[0].id}
            options={workshops.map((w) => ({ value: w.id, label: w.name }))}
            onChange={onWorkshop}
          />
          <p className="text-xs text-muted-foreground">{app.name} solo verá el taller que elijas.</p>
        </div>
      )}

      {workshops.length > 0 && (
        <ul className="space-y-2 rounded-xl bg-muted p-3 text-sm">
          {(canWrite
            ? ["Podrá consultar los datos del taller.", "Podrá crear clientes, vehículos, citas, órdenes y cotizaciones, trabajar las órdenes, el almacén y las compras.", "Facturará y registrará dinero (cobros, pagos, gastos y caja) solo si lo activas en Ajustes → Claude.", "No podrá anular ni borrar."]
            : ["Podrá consultar los datos del taller.", "No podrá crear, cambiar ni borrar nada."]
          ).map((line) => (
            <li key={line} className="flex gap-2">
              <CheckIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Button variant="outline" loading={busy === "deny"} disabled={busy !== null} onClick={() => onDecide(false)}>
          Cancelar
        </Button>
        <Button loading={busy === "allow"} disabled={busy !== null || !workshopId} onClick={() => onDecide(true)}>
          Autorizar
        </Button>
      </div>

      <div className="space-y-1 text-center text-xs break-words text-muted-foreground">
        <p>
          {email ? `Sesión de ${email}. ` : ""}
          <button type="button" className="underline underline-offset-4" onClick={onSwitchAccount}>
            Cambiar de cuenta
          </button>
        </p>
        {app.host && (
          <p>
            Volverás a {app.host}
            {app.isClaude ? "" : " · nombre sin verificar"}
          </p>
        )}
      </div>
    </div>
  );
}
