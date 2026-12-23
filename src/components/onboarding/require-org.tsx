"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useOrg } from "@/components/providers/org-provider";
import { Spinner } from "@/components/ui/spinner";

/** La app necesita un taller: una cuenta sin ninguno va a /onboarding a crearlo o a unirse. */
export function RequireOrg({ children }: { children: React.ReactNode }) {
  const { needsOnboarding } = useOrg();
  const router = useRouter();

  useEffect(() => {
    if (needsOnboarding) router.replace("/onboarding");
  }, [needsOnboarding, router]);

  if (needsOnboarding) {
    return (
      <div className="flex min-h-svh flex-1 items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }
  return children;
}
