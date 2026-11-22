"use client";

import Link from "next/link";
import { ContactBookIcon, PlusSignIcon, ShoppingCart01Icon } from "hugeicons-react";
import { buttonVariants } from "@/components/ui/button";

const quickActions = [
  { label: "Nueva orden", href: "/ordenes?new=1", icon: PlusSignIcon },
  { label: "Nueva venta", href: "/ventas?new=1", icon: ShoppingCart01Icon },
  { label: "Nueva persona", href: "/clientes?new=1", icon: ContactBookIcon },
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
