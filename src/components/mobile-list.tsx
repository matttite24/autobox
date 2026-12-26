import type { ReactNode } from "react";
import { PhoneIcon, WhatsappIcon } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { contactLinks } from "@/lib/contact";

/** En el teléfono, las tablas de las listas se muestran como tarjetas. */
export function MobileList({ loading, empty, children }: { loading: boolean; empty?: ReactNode; children: ReactNode }) {
  if (loading) {
    return (
      <div className="flex flex-col gap-2 p-3 md:hidden">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
      </div>
    );
  }
  if (empty) return <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-muted-foreground md:hidden">{empty}</div>;
  return <ul className="flex flex-col gap-2 p-3 md:hidden">{children}</ul>;
}

/** Toda la tarjeta abre el detalle; `actions` queda por encima y se pulsa aparte. */
export function MobileCard({ label, onOpen, children, actions }: { label: string; onOpen: () => void; children: ReactNode; actions?: ReactNode }) {
  return (
    <li className="relative rounded-xl border bg-card p-3.5">
      <button type="button" onClick={onOpen} aria-haspopup="dialog" aria-label={label} className="absolute inset-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50 active:bg-muted/40" />
      {children}
      {actions && <div className="relative mt-3 flex flex-wrap gap-2">{actions}</div>}
    </li>
  );
}

export function ContactActions({ phone, name }: { phone?: string; name: string }) {
  const { tel, whatsapp } = contactLinks(phone);
  return (
    <>
      {tel && (
        <a href={tel} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label={`Llamar a ${name}`}>
          <PhoneIcon className="size-4" aria-hidden="true" /> Llamar
        </a>
      )}
      {whatsapp && (
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })} aria-label={`Escribir por WhatsApp a ${name}`}>
          <WhatsappIcon className="size-4 text-success-foreground" aria-hidden="true" /> WhatsApp
        </a>
      )}
    </>
  );
}
