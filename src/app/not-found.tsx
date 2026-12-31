import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="space-y-1">
        <h1 className="text-base font-semibold">Esta página no existe</h1>
        <p className="max-w-sm text-sm text-muted-foreground">Puede que el enlace esté mal copiado o sea antiguo.</p>
      </div>
      <Button render={<Link href="/inicio" />}>Ir al inicio</Button>
    </main>
  );
}
