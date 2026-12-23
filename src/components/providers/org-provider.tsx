"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useConvexAuth } from "convex/react";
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
  /** Todos los talleres a los que pertenece el usuario. */
  orgs: OrgSummary[];
  setOrgId: (id: Id<"organizations">) => void;
  isLoading: boolean;
}

const OrgContext = createContext<OrgContextType>({
  orgId: null,
  role: null,
  orgs: [],
  setOrgId: () => {},
  isLoading: true,
});

export function useOrg() {
  return useContext(OrgContext);
}

const STORAGE_KEY = "autobox.activeOrgId";

export function OrgProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading: isAuthLoading } = useConvexAuth();
  const [storedId, setStoredId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const orgs = useQuery(api.organizations.listMine, isAuthenticated ? {} : "skip");
  const initDefaultOrg = useMutation(api.organizations.initDefaultOrg);
  const acceptPending = useMutation(api.organizations.acceptPendingInvitations);

  useEffect(() => {
    setStoredId(localStorage.getItem(STORAGE_KEY));
  }, []);

  // Aplica invitaciones pendientes al correo del usuario y, si aún no tiene taller, crea uno por defecto.
  useEffect(() => {
    if (!isAuthenticated) {
      setReady(false);
      return;
    }
    let mounted = true;
    (async () => {
      try {
        await acceptPending();
        await initDefaultOrg();
      } catch (error) {
        console.error("Error initializing organization:", error);
      } finally {
        if (mounted) setReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [isAuthenticated, acceptPending, initDefaultOrg]);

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
      orgs: list,
      setOrgId,
      isLoading: isAuthLoading || (isAuthenticated && (!ready || orgs === undefined || !active)),
    };
  }, [orgs, storedId, setOrgId, isAuthLoading, isAuthenticated, ready]);

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}
