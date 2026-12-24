"use client";

import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { ClienteForm, ClientDoc } from "@/components/clientes/cliente-form";
import { ClientDetailsSheet } from "@/components/clientes/client-details-sheet";
import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { AppHeader } from "@/components/app-header";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { usePagination } from "@/hooks/use-pagination";
import { PaginationBar } from "@/components/pagination-bar";
import { useDebounce } from "@/hooks/use-debounce";
import { useStableQuery } from "@/hooks/use-stable-query";
import { PencilEdit01Icon, UserGroupIcon } from "hugeicons-react";
import { HoverIcon } from "@/components/icons/hover-icon";
import { Add01Icon as AnimatedAddIcon } from "@/components/icons/add-0-1";
import { Badge } from "@/components/ui/badge";
import { FilterChips, type ChipOption } from "@/components/list-toolbar";
import { ContactActions, MobileCard, MobileList } from "@/components/mobile-list";
import { ImportPeopleDialog } from "@/components/clientes/import-people-dialog";

type TypeFilter = "Cliente" | "Proveedor" | "Trabajador" | "Todos";

const TYPE_OPTIONS: ChipOption<TypeFilter>[] = [
  { value: "Todos", label: "Todos" },
  { value: "Cliente", label: "Clientes" },
  { value: "Proveedor", label: "Proveedores" },
  { value: "Trabajador", label: "Trabajadores" },
];

export default function ClientesPage() {
  const { orgId } = useOrg();
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("Todos");
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearchTerm = useDebounce(searchTerm);

  // Búsqueda y tipo se resuelven en el servidor (sin tildes ni mayúsculas)
  const allClients = useStableQuery(
    api.clients.get,
    orgId
      ? { orgId, type: typeFilter === "Todos" ? undefined : typeFilter, searchTerm: debouncedSearchTerm.trim() || undefined }
      : "skip",
  ) as ClientDoc[] | undefined;
  const clients = allClients;
  const filtering = Boolean(debouncedSearchTerm.trim() || typeFilter !== "Todos");

  const searchParams = useSearchParams();
  const router = useRouter();
  const clientId = searchParams.get("clientId");
  const isNew = searchParams.get("new") === "1";
  const [selectedClient, setSelectedClient] = useState<ClientDoc | null>(null);
  const [newFormOpen, setNewFormOpen] = useState(() => isNew);

  const selectedClientFromQuery = allClients?.find((c) => c._id === clientId) ?? null;
  const activeClient = selectedClient ?? selectedClientFromQuery;

  useEffect(() => {
    if (isNew) {
      queueMicrotask(() => setNewFormOpen(true));
      router.replace("/clientes", { scroll: false });
      return;
    }
    if (clientId) {
      if (!allClients) return; // wait for clients to load before clearing URL
      router.replace("/clientes", { scroll: false });
    }
  }, [clientId, isNew, allClients, router]);

  useNewShortcut(() => setNewFormOpen(true));
  const { page, setPage, totalPages, paginatedItems: pagedClients, total } = usePagination(clients, 20, [debouncedSearchTerm, typeFilter]);

  return (
    <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
      <AppHeader
        title="Personas"
        mobileTitle="Personas"
        stacked
        search={{ value: searchTerm, onChange: setSearchTerm, placeholder: "Buscar personas..." }}
        filtersActive={!!searchTerm.trim() || typeFilter !== "Todos"}
        onClearFilters={() => { setSearchTerm(""); setTypeFilter("Todos"); }}
        filters={<FilterChips label="Tipo de persona" caption="Tipo:" value={typeFilter} onChange={(next) => { setTypeFilter(next); setPage(1); }} options={TYPE_OPTIONS} />}
        view={
          <>
            {orgId && <ImportPeopleDialog orgId={orgId} />}
            <Button size="sm" className="shrink-0" onClick={() => setNewFormOpen(true)} aria-label="Nueva persona">
              <HoverIcon icon={AnimatedAddIcon} size={16} />
              <span className="hidden sm:inline">Nueva Persona</span>
            </Button>
          </>
        }
      >
        <ClienteForm open={newFormOpen} onOpenChange={setNewFormOpen} />
      </AppHeader>
      <main className="flex-1 flex flex-col overflow-hidden min-w-0">
        <div className="flex-1 overflow-auto">
          <MobileList
            loading={clients === undefined}
            empty={clients?.length === 0 ? <p>{filtering ? "Sin coincidencias con los filtros actuales." : "Aún no hay personas registradas."}</p> : undefined}
          >
            {(pagedClients ?? []).map((client) => (
              <MobileCard
                key={client._id}
                label={client.name}
                onOpen={() => setSelectedClient(client)}
                actions={client.phone ? <ContactActions phone={client.phone} name={client.name} /> : undefined}
              >
                <p className="font-medium">{client.name}</p>
                <p className="mt-0.5 text-sm tabular-nums text-muted-foreground">
                  {[client.documentId && `CI/RUC ${client.documentId}`, client.phone || "Sin teléfono"].filter(Boolean).join(" · ")}
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {(client.roles && client.roles.length > 0 ? client.roles : [client.type || "Cliente"]).map((role) => (
                    <Badge key={role} variant={role === "Cliente" ? "secondary" : role === "Proveedor" ? "info" : "outline"} size="sm">{role}</Badge>
                  ))}
                </div>
              </MobileCard>
            ))}
          </MobileList>
          <div className="hidden md:block">
          <Table>
          <TableHeader className="[&_th]:bg-muted/72 [&_th]:font-semibold [&_th]:text-foreground/80 [&_th:first-child]:pl-6 [&_th:last-child]:pr-6">
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead className="hidden md:table-cell">Correo</TableHead>
              <TableHead className="hidden sm:table-cell">Teléfono</TableHead>
              <TableHead className="hidden lg:table-cell">Empresa</TableHead>
              <TableHead className="w-[60px]"><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="[&_td]:py-3.5 [&_td:first-child]:pl-6 [&_td:last-child]:pr-6">
            {clients === undefined ? (
              Array.from({ length: 10 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell className="hidden md:table-cell"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="hidden sm:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="hidden lg:table-cell"><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell><div className="flex justify-end"><Skeleton className="h-8 w-8 rounded-md" /></div></TableCell>
                </TableRow>
              ))
            ) : clients.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  <div className="flex flex-col items-center justify-center gap-2 py-6">
                    {filtering ? (
                      <>
                        <p>Sin coincidencias con los filtros actuales.</p>
                        <Button variant="outline" size="sm" onClick={() => { setSearchTerm(""); setTypeFilter("Todos"); }}>Limpiar filtros</Button>
                      </>
                    ) : (
                      <>
                        <UserGroupIcon className="size-8 opacity-30" />
                        <p>Aún no hay personas registradas.</p>
                        <Button variant="outline" size="sm" onClick={() => setNewFormOpen(true)}>Registrar la primera persona</Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              (pagedClients ?? []).map((client) => (
                <TableRow
                  key={client._id}
                  className="cursor-pointer hover:bg-muted/50 transition-colors"
                >
                  <TableCell className="font-medium">
                    {/* El botón se estira sobre la fila: toda la fila abre el perfil y es operable con teclado */}
                    <button
                      type="button"
                      onClick={() => setSelectedClient(client)}
                      aria-haspopup="dialog"
                      className="rounded-sm text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
                    >
                      {client.name}
                    </button>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {(client.roles && client.roles.length > 0 ? client.roles : [client.type || "Cliente"]).map((role) => (
                        <Badge key={role} variant={role === "Cliente" ? "secondary" : role === "Proveedor" ? "info" : "outline"} size="sm">{role}</Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{client.email || "—"}</TableCell>
                  <TableCell className="hidden tabular-nums sm:table-cell">{client.phone || "—"}</TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">{client.company || "—"}</TableCell>
                  <TableCell className="relative z-10 text-right">
                    <ClienteForm
                      client={client}
                      trigger={
                        <Button variant="ghost" size="icon" aria-label={`Editar ${client.name}`} title="Editar">
                          <PencilEdit01Icon className="size-4 text-muted-foreground" />
                        </Button>
                      }
                    />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
          </Table>
          </div>
        </div>
        <div className="shrink-0 border-t bg-background px-6 py-4">
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={total} pageSize={20} />
        </div>
      </main>

      <ClientDetailsSheet 
        client={activeClient} 
        open={!!activeClient} 
        onOpenChange={(open) => !open && setSelectedClient(null)} 
      />
    </div>
  );
}
