"use client";

import { PEOPLE_TOUR } from "@/lib/tours";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useQuery } from "convex-helpers/react/cache";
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
import { usePageSize } from "@/hooks/use-page-size";
import { PaginationBar } from "@/components/pagination-bar";
import { useDebounce } from "@/hooks/use-debounce";
import { useStableQuery } from "@/hooks/use-stable-query";
import { PencilIcon, UsersIcon, PlusIcon, UserIcon, TruckIcon, WrenchIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { FilterChips, type ChipOption } from "@/components/list-toolbar";
import { ContactActions, MobileCard, MobileList } from "@/components/mobile-list";
import { ImportPeopleDialog } from "@/components/clientes/import-people-dialog";

type TypeFilter = "Cliente" | "Proveedor" | "Trabajador" | "Todos";

const TYPE_OPTIONS: ChipOption<TypeFilter>[] = [
  { value: "Todos", label: "Todos", icon: UsersIcon },
  { value: "Cliente", label: "Clientes", icon: UserIcon },
  { value: "Proveedor", label: "Proveedores", icon: TruckIcon },
  { value: "Trabajador", label: "Trabajadores", icon: WrenchIcon },
];

export default function ClientesPage() {
  const { orgId } = useOrg();
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("Todos");
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearchTerm = useDebounce(searchTerm);

  const [pageSize] = usePageSize(20);
  const [pageState, setPageState] = useState({ key: "", page: 1 });
  // Cambiar la búsqueda o el tipo vuelve a la primera página
  const key = JSON.stringify([debouncedSearchTerm, typeFilter, pageSize]);
  if (pageState.key !== key) setPageState({ key, page: 1 });
  // Búsqueda, tipo y páginas se resuelven en el servidor (sin tildes ni mayúsculas)
  const result = useStableQuery(
    api.clients.page,
    orgId
      ? { orgId, type: typeFilter === "Todos" ? undefined : typeFilter, search: debouncedSearchTerm, page: pageState.key === key ? pageState.page : 1, size: pageSize }
      : "skip",
  );
  const clients = result?.rows as ClientDoc[] | undefined;
  const total = result?.total ?? 0;
  const page = result?.page ?? 1;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const setPage = (next: number) => setPageState({ key, page: next });
  const filtering = Boolean(debouncedSearchTerm.trim() || typeFilter !== "Todos");

  const searchParams = useSearchParams();
  const router = useRouter();
  const isNew = searchParams.get("new") === "1";
  const [newFormOpen, setNewFormOpen] = useState(() => isNew);
  // Se guarda el id y no la persona: el perfil muestra siempre los datos actuales
  const [profileId, setProfileId] = useState<Id<"clients"> | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const profile = useQuery(api.clients.getById, profileId ? { id: profileId } : "skip");
  const openProfile = (id: Id<"clients">) => { setProfileId(id); setProfileOpen(true); };

  useEffect(() => {
    if (!isNew) return;
    queueMicrotask(() => setNewFormOpen(true));
    router.replace("/clientes", { scroll: false });
  }, [isNew, router]);

  useNewShortcut(() => setNewFormOpen(true));

  return (
    <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
      <AppHeader tour={PEOPLE_TOUR}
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
            <Button data-tour="persona-nueva" size="sm" className="shrink-0" onClick={() => setNewFormOpen(true)} aria-label="Nueva persona">
              <PlusIcon className="size-4" />
              <span className="hidden sm:inline">Nueva Persona</span>
            </Button>
          </>
        }
      >
        <ClienteForm open={newFormOpen} onOpenChange={setNewFormOpen} />
      </AppHeader>
      <main data-tour="lista" className="@container flex-1 flex flex-col overflow-hidden min-w-0">
        <div className="flex-1 overflow-auto">
          <MobileList
            loading={clients === undefined}
            empty={clients?.length === 0 ? <p>{filtering ? "Sin coincidencias con los filtros actuales." : "Aún no hay personas registradas."}</p> : undefined}
          >
            {(clients ?? []).map((client) => (
              <MobileCard
                key={client._id}
                label={client.name}
                onOpen={() => openProfile(client._id)}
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
              <TableHead className="hidden @3xl:table-cell">Correo</TableHead>
              <TableHead className="hidden @2xl:table-cell">Teléfono</TableHead>
              <TableHead className="hidden @5xl:table-cell">Empresa</TableHead>
              <TableHead className="w-[60px]"><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="[&_td]:py-3.5 [&_td:first-child]:pl-6 [&_td:last-child]:pr-6">
            {clients === undefined ? (
              Array.from({ length: 10 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-32" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-20" /></TableCell>
                  <TableCell className="hidden @3xl:table-cell"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="hidden @2xl:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  <TableCell className="hidden @5xl:table-cell"><Skeleton className="h-4 w-32" /></TableCell>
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
                        <UsersIcon className="size-8 opacity-30" />
                        <p>Aún no hay personas registradas.</p>
                        <Button variant="outline" size="sm" onClick={() => setNewFormOpen(true)}>Registrar la primera persona</Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              (clients ?? []).map((client) => (
                <TableRow
                  key={client._id}
                  className="cursor-pointer hover:bg-muted/50 transition-colors"
                >
                  <TableCell className="min-w-32 whitespace-normal break-words leading-snug font-medium">
                    {/* El botón se estira sobre la fila: toda la fila abre el perfil y es operable con teclado */}
                    <button
                      type="button"
                      onClick={() => openProfile(client._id)}
                      aria-haspopup="dialog"
                      className="rounded-sm text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
                    >
                      {client.name}
                    </button>
                    {client.phone && <span className="block text-xs font-normal tabular-nums text-muted-foreground @2xl:hidden">{client.phone}</span>}
                    {client.email && <span className="block text-xs font-normal wrap-anywhere text-muted-foreground @3xl:hidden">{client.email}</span>}
                    {client.company && <span className="block text-xs font-normal text-muted-foreground @5xl:hidden">{client.company}</span>}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {(client.roles && client.roles.length > 0 ? client.roles : [client.type || "Cliente"]).map((role) => (
                        <Badge key={role} variant={role === "Cliente" ? "secondary" : role === "Proveedor" ? "info" : "outline"} size="sm">{role}</Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="hidden min-w-32 whitespace-normal break-words leading-snug wrap-anywhere text-muted-foreground @3xl:table-cell">{client.email || "—"}</TableCell>
                  <TableCell className="hidden tabular-nums @2xl:table-cell">{client.phone || "—"}</TableCell>
                  <TableCell className="hidden whitespace-normal break-words leading-snug text-muted-foreground @5xl:table-cell">{client.company || "—"}</TableCell>
                  <TableCell className="relative z-10 text-right">
                    <ClienteForm
                      client={client}
                      trigger={
                        <Button variant="ghost" size="icon" aria-label={`Editar ${client.name}`} title="Editar">
                          <PencilIcon className="size-4 text-muted-foreground" />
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
          {result?.capped && <p className="pb-2 text-xs text-muted-foreground">Hay más personas de las que se pueden revisar a la vez. Usa el buscador.</p>}
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={result?.total} pageSize={20} />
        </div>
      </main>

      <ClientDetailsSheet
        client={(profile as ClientDoc | null | undefined) ?? null}
        open={profileOpen && profile !== null}
        onOpenChange={setProfileOpen}
      />
    </div>
  );
}
