import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { AppRole, AppUser, Session } from "../types/app";
import type { RolePermissionMap } from "../lib/permissions";
import {
  clearPersistedSession,
  readPersistedSession,
  writePersistedSession,
} from "../lib/sessionStorage";
import { supabase } from "../lib/supabase";

type Row = { resource: string; can_view: boolean; can_edit: boolean };

type AuthContextValue = {
  session: Session | null;
  rehydrating: boolean;
  loginByUserId: (userId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  logout: () => void;
  canView: (resource: string) => boolean;
  canEdit: (resource: string) => boolean;
  getResource: (resource: string) => { can_view: boolean; can_edit: boolean } | undefined;
  /** True when no resource grants CanView — UI forces Exchange with a warning */
  forcedExchange: boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function rowsToMap(rows: Row[]): RolePermissionMap {
  const m: RolePermissionMap = {};
  for (const r of rows) {
    m[r.resource] = { can_view: r.can_view, can_edit: r.can_edit };
  }
  return m;
}

async function fetchRolePermissionRows(
  role: AppRole,
): Promise<{ rows: Row[] } | { error: string }> {
  if (!supabase) return { error: "Supabase is not configured." };

  const { data, error } = await supabase
    .from("role_permission")
    .select("resource, can_view, can_edit")
    .eq("role", role);

  if (error) return { error: error.message };
  const rows = (data ?? []) as Row[];
  return { rows };
}

function computeForcedExchange(byResource: RolePermissionMap): boolean {
  const v = (k: string) => byResource[k]?.can_view === true;
  const anyView =
    v("exchange") ||
    v("transfers") ||
    v("wallets") ||
    v("reports") ||
    v("manager") ||
    v("admin");
  return !anyView;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [rehydrating, setRehydrating] = useState(true);

  const logout = useCallback(() => {
    clearPersistedSession();
    setSession(null);
  }, []);

  const loginByUserId = useCallback(
    async (userId: string): Promise<{ ok: true } | { ok: false; message: string }> => {
      if (!supabase) {
        return { ok: false, message: "Supabase is not configured." };
      }

      const { data: userRow, error: userErr } = await supabase
        .from("app_user")
        .select("id, display_name, role, active, company_id")
        .eq("id", userId)
        .maybeSingle();

      if (userErr) return { ok: false, message: userErr.message };
      if (!userRow) return { ok: false, message: "User not found." };
      if (!userRow.active) return { ok: false, message: "This user is disabled." };

      const role = userRow.role as AppRole;
      const permResult = await fetchRolePermissionRows(role);
      if ("error" in permResult) return { ok: false, message: permResult.error };

      if (permResult.rows.length === 0) {
        return {
          ok: false,
          message:
            "No permissions are configured for this role in the database. Add rows to public.role_permission before logging in.",
        };
      }

      const byResource = rowsToMap(permResult.rows);

      const user: AppUser = {
        id: userRow.id,
        display_name: userRow.display_name,
        role,
        active: userRow.active,
        company_id: userRow.company_id ?? null,
      };

      setSession({ user, byResource });
      writePersistedSession({
        userId: user.id,
        displayName: user.display_name,
        role: user.role,
      });
      return { ok: true };
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const persisted = readPersistedSession();
      if (!persisted || !supabase) {
        if (!cancelled) setRehydrating(false);
        return;
      }

      const { data: userRow, error: userErr } = await supabase
        .from("app_user")
        .select("id, display_name, role, active, company_id")
        .eq("id", persisted.userId)
        .maybeSingle();

      if (cancelled) return;

      if (userErr || !userRow || !userRow.active) {
        clearPersistedSession();
        setRehydrating(false);
        return;
      }

      const role = userRow.role as AppRole;
      const permResult = await fetchRolePermissionRows(role);
      if (cancelled) return;

      if ("error" in permResult) {
        clearPersistedSession();
        setRehydrating(false);
        return;
      }

      if (permResult.rows.length === 0) {
        clearPersistedSession();
        setRehydrating(false);
        return;
      }

      setSession({
        user: {
          id: userRow.id,
          display_name: userRow.display_name,
          role,
          active: userRow.active,
          company_id: userRow.company_id ?? null,
        },
        byResource: rowsToMap(permResult.rows),
      });
      setRehydrating(false);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const getResource = useCallback(
    (resource: string) => session?.byResource[resource],
    [session],
  );

  const canView = useCallback(
    (resource: string) => session?.byResource[resource]?.can_view ?? false,
    [session],
  );

  const canEdit = useCallback(
    (resource: string) => session?.byResource[resource]?.can_edit ?? false,
    [session],
  );

  const forcedExchange = useMemo(
    () => (session ? computeForcedExchange(session.byResource) : false),
    [session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      rehydrating,
      loginByUserId,
      logout,
      canView,
      canEdit,
      getResource,
      forcedExchange,
    }),
    [session, rehydrating, loginByUserId, logout, canView, canEdit, getResource, forcedExchange],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
