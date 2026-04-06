import type { RolePermissionMap } from "../lib/permissions";

export type AppRole = "owner" | "admin" | "manager" | "employee";

export type AppUser = {
  id: string;
  display_name: string;
  role: AppRole;
  active: boolean;
  /** Optional company scope for Admin (future repository filtering) */
  company_id?: string | null;
};

export type Session = {
  user: AppUser;
  /** Effective permissions from public.role_permission */
  byResource: RolePermissionMap;
};
