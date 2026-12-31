"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { BrandMark } from "@/components/brand-mark";
import { CreateOrgDialog } from "@/components/create-org-dialog";
import { ChevronDownIcon } from "@/components/icons";
import { useOrg } from "@/components/providers/org-provider";
import { DropdownMenu, DropdownMenuItem, DropdownMenuPopup, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Icono de la app y taller activo, en la barra superior. En el teléfono queda solo el icono. */
export function OrgSwitcher({ className }: { className?: string }) {
  const { orgId, orgs, setOrgId } = useOrg();
  const org = useQuery(api.organizations.current, orgId ? { orgId } : "skip");
  const [creating, setCreating] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-label={`Taller ${org?.name ?? ""}. Cambiar de taller`}
              className={cn("flex h-9 min-w-0 items-center gap-2 rounded-lg px-1.5 text-sm font-semibold text-sidebar-foreground outline-none transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring md:px-2.5", className)}
            >
              <BrandMark className="size-6 shrink-0" />
              {org ? <span className="hidden max-w-56 truncate md:inline">{org.name}</span> : <Skeleton className="hidden h-4 w-24 md:block" />}
              <ChevronDownIcon className="hidden size-4 shrink-0 md:block" aria-hidden="true" />
            </button>
          }
        />
        <DropdownMenuPopup align="start" side="bottom" sideOffset={4} className="min-w-56 py-1.5">
          <div className="px-3 py-1.5 text-xs font-semibold text-muted-foreground">Tus talleres</div>
          {orgs.map((o) => (
            <DropdownMenuItem key={o._id} onClick={() => setOrgId(o._id)} className={cn(o._id === orgId && "bg-accent text-accent-foreground")}>
              <span className="flex-1 truncate">{o.name}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onClick={() => setCreating(true)}>
            <span className="flex-1">+ Crear taller</span>
          </DropdownMenuItem>
        </DropdownMenuPopup>
      </DropdownMenu>
      <CreateOrgDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
