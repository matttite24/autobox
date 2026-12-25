"use client";

import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import Link from "next/link";
import { cn } from "@/lib/utils";
import {
  ContactBookIcon,
  PackageIcon,
  ShoppingCartAdd01Icon,
  BankIcon,
  Cash02Icon,
  CheckmarkCircle01Icon,
  ArrowRight01Icon,
} from "hugeicons-react";

type OnboardingStatus = {
  hasClient: boolean;
  hasProduct: boolean;
  hasPurchase: boolean;
  hasBank: boolean;
  hasCashSession: boolean;
};

interface Step {
  key: keyof OnboardingStatus;
  label: string;
  description: string;
  href: string;
  icon: React.ElementType;
}

const STEPS: Step[] = [
  {
    key: "hasClient",
    label: "Añade un cliente o proveedor",
    description: "Registra tu primera persona de contacto.",
    href: "/clientes?new=1",
    icon: ContactBookIcon,
  },
  {
    key: "hasProduct",
    label: "Añade un producto al inventario",
    description: "Carga los productos o repuestos que manejas.",
    href: "/inventario",
    icon: PackageIcon,
  },
  {
    key: "hasPurchase",
    label: "Registra tu primera compra",
    description: "Lleva el control de tus compras a proveedores.",
    href: "/compras",
    icon: ShoppingCartAdd01Icon,
  },
  {
    key: "hasBank",
    label: "Configura una cuenta bancaria",
    description: "Necesaria para registrar cobros y transferencias.",
    href: "/ajustes?section=finanzas",
    icon: BankIcon,
  },
  {
    key: "hasCashSession",
    label: "Abre tu primera caja del día",
    description: "Inicia el control de efectivo diario.",
    href: "/finanzas",
    icon: Cash02Icon,
  },
];

export function OnboardingChecklist() {
  const { orgId } = useOrg();
  const status = useQuery(
    api.onboarding.getStatus,
    orgId ? { orgId: orgId as Id<"organizations"> } : "skip"
  ) as OnboardingStatus | undefined;

  if (status === undefined) return null;

  const completed = STEPS.filter((s) => status[s.key]).length;
  const total = STEPS.length;
  const allDone = completed === total;

  if (allDone) return null;

  const progress = Math.round((completed / total) * 100);

  return (
    <section className="overflow-hidden rounded-xl border bg-card" aria-labelledby="onboarding-title">
      <div className="border-b px-5 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <h2 id="onboarding-title" className="text-sm font-semibold">Primeros pasos</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {completed} de {total} completados
            </p>
          </div>
          <span className="text-xs font-medium tabular-nums text-muted-foreground">{progress}%</span>
        </div>
        <div
          role="progressbar"
          aria-label="Avance de los primeros pasos"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-success transition-[width] duration-500" style={{ width: `${progress}%` }} />
        </div>
      </div>

      <ul className="divide-y">
        {STEPS.map((step) => {
          const done = status[step.key];
          const Icon = step.icon;
          const body = (
            <>
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full",
                  done ? "bg-success/10 text-success-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                {done ? <CheckmarkCircle01Icon className="size-4" aria-hidden="true" /> : <Icon className="size-4" aria-hidden="true" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate text-sm font-medium", done && "text-muted-foreground line-through")}>{step.label}</span>
                {!done && <span className="block truncate text-xs text-muted-foreground">{step.description}</span>}
              </span>
              {!done && <ArrowRight01Icon className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />}
            </>
          );
          return (
            <li key={step.key}>
              {done ? (
                <div className="flex items-center gap-3 px-5 py-3">{body}</div>
              ) : (
                <Link
                  href={step.href}
                  className="group flex items-center gap-3 px-5 py-3 outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
                >
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
