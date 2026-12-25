"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useConvexAuth } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";

export type OrgSummary = {
  _id: Id<"organizations">;
  name: string;
  role: "owner" | "admin" | "member";
};

interface OrgContextType {
  /** Taller activo. */
  orgId: Id<"organizations"> | null;
  /** Rol del usuario en el taller activo. */
  role: OrgSummary["role"] | null;
  /** Propietario o administrador del taller activo. */
  isManager: boolean;
  /** Todos los talleres a los que pertenece el usuario. */
  orgs: OrgSummary[];
  setOrgId: (id: Id<"organizations">) => void;
  isLoading: boolean;
  /** Sesión iniciada pero sin ningún taller: debe pasar por /onboarding. */
  needsOnboarding: boolean;
}

const OrgContext = createContext<OrgContextType>({
  orgId: null,
  role: null,
  isManager: false,
  orgs: [],
  setOrgId: () => {},
  isLoading: true,
  needsOnboarding: false,
});

export function useOrg() {
  return useContext(OrgContext);
}

const STORAGE_KEY = "autobox.activeOrgId";

export function OrgProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading: isAuthLoading } = useConvexAuth();
  const [storedId, setStoredId] = useState<string | null>(null);

  const orgs = useQuery(api.organizations.listMine, isAuthenticated ? {} : "skip");
  useEffect(() => {
    setStoredId(localStorage.getItem(STORAGE_KEY));
  }, []);

  const setOrgId = useCallback((id: Id<"organizations">) => {
    localStorage.setItem(STORAGE_KEY, id);
    setStoredId(id);
  }, []);

  const value = useMemo<OrgContextType>(() => {
    const list = (orgs ?? []) as OrgSummary[];
    // El guardado en localStorage solo vale si el usuario sigue perteneciendo a ese taller.
    const active = list.find((o) => o._id === storedId) ?? list[0] ?? null;
    return {
      orgId: active?._id ?? null,
      role: active?.role ?? null,
      isManager: active?.role === "owner" || active?.role === "admin",
      orgs: list,
      setOrgId,
      isLoading: isAuthLoading || (isAuthenticated && (orgs === undefined || !active)),
      needsOnboarding: isAuthenticated && orgs !== undefined && orgs.length === 0,
    };
  }, [orgs, storedId, setOrgId, isAuthLoading, isAuthenticated]);

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}
