"use client";

import { useState } from "react";
import { BellIcon } from "@/components/icons";
import { NotificationsSheet, useNotificationCount } from "@/components/notifications/notifications-sheet";
import { useOrg } from "@/components/providers/org-provider";
import { Button } from "@/components/ui/button";

/** Campana de la barra superior, con el número de avisos sin leer. */
export function NotificationsButton() {
  const { orgId } = useOrg();
  const count = useNotificationCount(orgId ?? undefined);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button type="button" variant="ghost" size="icon" className="relative shrink-0 text-muted-foreground" aria-label={count > 0 ? `Notificaciones: ${count}` : "Notificaciones"} title="Notificaciones" onClick={() => setOpen(true)}>
        <BellIcon size={18} />
        {count > 0 && (
          <span aria-hidden="true" className="absolute right-0 top-0 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold leading-none text-white">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </Button>
      {orgId && <NotificationsSheet open={open} onOpenChange={setOpen} orgId={orgId} />}
    </>
  );
}
