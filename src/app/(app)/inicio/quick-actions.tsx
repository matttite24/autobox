"use client";

import Link from "next/link";
import { ContactsIcon, PlusIcon, ShoppingCartIcon } from "@/components/icons";
import { buttonVariants } from "@/components/ui/button";

const quickActions = [
  { label: "Nueva orden", href: "/ordenes?new=1", icon: PlusIcon },
  { label: "Nueva venta", href: "/ventas?new=1", icon: ShoppingCartIcon },
  { label: "Nueva persona", href: "/clientes?new=1", icon: ContactsIcon },
];

/** Atajos a los formularios de alta más usados. Es un componente de cliente porque `buttonVariants` lo es. */
export function QuickActions() {
  return (
    <nav aria-label="Accesos rápidos" className="flex flex-wrap gap-2">
      {quickActions.map(({ label, href, icon: Icon }) => (
        <Link key={label} href={href} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <Icon className="size-4" aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
