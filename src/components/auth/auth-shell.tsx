import { Invoice01Icon, PackageIcon, Settings03Icon, ShoppingCartAdd01Icon, Task01Icon, UserGroupIcon, Wallet01Icon } from "hugeicons-react";

const MODULES = [
  { icon: Task01Icon, label: "Órdenes" },
  { icon: PackageIcon, label: "Almacén" },
  { icon: Invoice01Icon, label: "Ventas" },
  { icon: ShoppingCartAdd01Icon, label: "Compras" },
  { icon: UserGroupIcon, label: "Clientes" },
  { icon: Wallet01Icon, label: "Finanzas" },
];

/** Cuadrícula de puntos de todo el fondo. */
function Pattern() {
  return (
    <svg aria-hidden="true" className="absolute inset-0 size-full text-foreground/10">
      <defs>
        <pattern id="auth-dots" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.25" fill="currentColor" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#auth-dots)" />
    </svg>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-3.5">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
        <Settings03Icon className="size-6" />
      </span>
      <div>
        <p className="text-2xl font-semibold leading-tight tracking-tight">Autobox</p>
        <p className="text-sm text-muted-foreground">Sistema de gestión de talleres</p>
      </div>
    </div>
  );
}

/** Marco de acceso y registro: puntos en todo el fondo, el formulario en una tarjeta a la izquierda y la marca a la derecha. El rojo va solo en el logo. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative grid min-h-svh flex-1 bg-muted lg:grid-cols-2">
      <Pattern />

      <main className="relative flex flex-col items-center justify-center gap-8 px-5 py-10">
        <div className="w-full max-w-sm lg:hidden">
          <Brand />
        </div>
        <div className="w-full max-w-sm rounded-2xl border bg-card p-6 text-card-foreground shadow-sm sm:p-8">{children}</div>
      </main>

      <aside className="relative hidden flex-col justify-center gap-12 p-12 lg:flex xl:p-20">
        <Brand />
        <ul className="grid max-w-sm grid-cols-3 gap-x-6 gap-y-7">
          {MODULES.map(({ icon: Icon, label }) => (
            <li key={label} className="flex flex-col items-start gap-2">
              <Icon className="size-6 text-muted-foreground" aria-hidden="true" />
              <span className="text-sm font-medium">{label}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
