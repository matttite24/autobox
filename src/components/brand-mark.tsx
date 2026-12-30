import { cn } from "@/lib/utils";

/** Marca de Autobox: tuerca hexagonal roja. El mismo dibujo está en `app/icon.svg` y en los PNG de la app. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="1.5 1.5 21 21" aria-hidden="true" className={cn("shrink-0", className)}>
      <path
        className="fill-red-600"
        d="M20.79 9.15C21.6 10.54 22 11.24 22 12s-.4 1.46-1.21 2.85l-1.92 3.31c-.8 1.39-1.21 2.08-1.87 2.46-.66.38-1.46.38-3.06.38h-3.88c-1.6 0-2.4 0-3.06-.38-.66-.38-1.07-1.07-1.87-2.46l-1.92-3.31C2.4 13.46 2 12.76 2 12s.4-1.46 1.21-2.85l1.92-3.31c.8-1.39 1.21-2.08 1.87-2.46C7.66 3 8.46 3 10.06 3h3.88c1.6 0 2.4 0 3.06.38.66.38 1.07 1.07 1.87 2.46z"
      />
      <circle cx="12" cy="12" r="3.6" fill="none" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}
