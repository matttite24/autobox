"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import { ClienteForm } from "@/components/clientes/cliente-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDeferredOpen } from "@/hooks/use-deferred-open";
import { useDebounce } from "@/hooks/use-debounce";
import { Search01Icon, UserAdd01Icon, UserIcon } from "hugeicons-react";

export type ClientChoice = { clientId?: Id<"clients">; clientName: string };

const ROW = "flex w-full flex-col rounded-lg border px-3 py-2 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50";

/** Se monta cerrado y abre enseguida, para que el panel entre con animación. */
function NewClient({ open, ...props }: Omit<React.ComponentProps<typeof ClienteForm>, "open"> & { open: boolean }) {
  return <ClienteForm {...props} open={useDeferredOpen(open) ?? false} />;
}

/**
 * Elegir a nombre de quién va una venta: un cliente registrado, un nombre sin registrar o Consumidor Final.
 * Un toque basta. `onCreating` avisa mientras el panel de cliente nuevo está abierto, para ocultar el de atrás.
 */
export function ClientPicker({ onPick, busy, onCreating }: { onPick: (choice: ClientChoice) => void; busy?: boolean; onCreating: (creating: boolean) => void }) {
  const { orgId } = useOrg();
  const [search, setSearch] = useState("");
  const term = useDebounce(search.trim(), 250);
  const results = useQuery(api.clients.search, orgId && term ? { orgId, type: "Cliente", query: term } : "skip");
  const matches = term ? (results ?? []).slice(0, 8) : [];
  const [creating, setCreating] = useState(false);
  // Cada alta usa un formulario nuevo, con lo que se había escrito en el buscador
  const [version, setVersion] = useState(0);

  const toggle = (next: boolean) => {
    setCreating(next);
    onCreating(next);
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search01Icon className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus
          aria-label="Buscar cliente"
          className="pl-9"
          placeholder="Buscar por nombre, cédula, teléfono o placa"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || busy) return;
            e.preventDefault();
            if (!search.trim()) onPick({ clientName: "Consumidor Final" });
            else if (matches[0]) onPick({ clientId: matches[0]._id, clientName: matches[0].name });
          }}
        />
      </div>

      {!search.trim() && (
        <button type="button" disabled={busy} onClick={() => onPick({ clientName: "Consumidor Final" })} className={ROW}>
          <span className="text-sm font-medium">Consumidor Final</span>
          <span className="text-xs text-muted-foreground">Sin datos fiscales · Enter</span>
        </button>
      )}

      {matches.map((client) => (
        <button key={client._id} type="button" disabled={busy} onClick={() => onPick({ clientId: client._id, clientName: client.name })} className={ROW}>
          <span className="truncate text-sm font-medium">{client.name}</span>
          {(client.documentId || client.phone) && <span className="text-xs text-muted-foreground">{[client.documentId, client.phone].filter(Boolean).join(" · ")}</span>}
        </button>
      ))}

      {term !== "" && results !== undefined && matches.length === 0 && <p className="px-1 text-sm text-muted-foreground">Sin clientes con «{term}».</p>}

      <div className="flex flex-wrap gap-2 pt-1">
        <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={busy} onClick={() => { setVersion((v) => v + 1); toggle(true); }}>
          <UserAdd01Icon className="size-4" />
          Crear cliente
        </Button>
        {search.trim() && (
          <Button type="button" variant="ghost" size="sm" className="max-w-full gap-1.5" disabled={busy} onClick={() => onPick({ clientName: search.trim() })}>
            <UserIcon className="size-4" />
            <span className="truncate">Usar «{search.trim()}» sin registrar</span>
          </Button>
        )}
      </div>

      {version > 0 && (
        <NewClient
          key={version}
          fixedType="Cliente"
          defaults={/^\d+$/.test(search.trim()) ? { documentId: search.trim() } : { name: search.trim() }}
          open={creating}
          onOpenChange={toggle}
          onCreated={(id) => onPick({ clientId: id as Id<"clients">, clientName: search.trim() || "Cliente" })}
        />
      )}
    </div>
  );
}
