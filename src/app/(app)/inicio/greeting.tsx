"use client";

import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";

function getGreeting(date: Date) {
  const hour = date.getHours();
  if (hour < 12) return "Buenos días";
  if (hour < 18) return "Buenas tardes";
  return "Buenas noches";
}

/**
 * Saludo según la hora del navegador. El servidor renderiza con su propia hora y zona horaria, así que el texto
 * puede diferir al hidratar: `suppressHydrationWarning` lo permite sin error (el navegador manda).
 */
export function GreetingMessage() {
  const currentUser = useQuery(api.users.currentUser, {});
  const now = new Date();
  const name = currentUser?.name?.split(" ")[0];

  return (
    <span className="flex flex-col gap-1">
      <span suppressHydrationWarning className="font-heading text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
        {getGreeting(now)}
        {name ? `, ${name}` : ""}
      </span>
      <span suppressHydrationWarning className="text-sm text-muted-foreground first-letter:uppercase">
        {now.toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" })}
      </span>
    </span>
  );
}
