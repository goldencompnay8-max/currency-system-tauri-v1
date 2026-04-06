/** Logical resources stored in public.role_permission.resource */
export const RESOURCE = {
  exchange: "exchange",
  transfers: "transfers",
  wallets: "wallets",
  reports: "reports",
  /** Companies + Admin-access inner tab (elevated Manager/Owner scope) */
  manager: "manager",
  /** Rates + Currencies/Users/Balances when acting as company Admin */
  admin: "admin",
} as const;

export type ResourceKey = (typeof RESOURCE)[keyof typeof RESOURCE];

export type ResourceAccess = { can_view: boolean; can_edit: boolean };

export type RolePermissionMap = Partial<Record<string, ResourceAccess>>;
