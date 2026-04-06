import type { AppRole } from "../types/app";
import type { ResourceAccess } from "./permissions";

/** Management outer tab: view Manager or Admin resource */
export function canViewManagementShell(by: (r: string) => boolean): boolean {
  return by("manager") || by("admin");
}

/** Inner tab: Companies — Owner/Manager (manager resource) or Admin (admin resource) */
export function canViewCompaniesTab(
  role: AppRole,
  get: (resource: string) => ResourceAccess | undefined,
): boolean {
  if (role === "owner" || role === "manager") return get("manager")?.can_view === true;
  if (role === "admin") return get("admin")?.can_view === true;
  return false;
}

/** Inner: Currencies, Users, Balances */
export function canViewSetupTabs(get: (resource: string) => ResourceAccess | undefined): boolean {
  return get("manager")?.can_view === true || get("admin")?.can_view === true;
}

/** Inner: Rates (company rate maintenance) */
export function canViewRatesTab(get: (resource: string) => ResourceAccess | undefined): boolean {
  return get("admin")?.can_view === true;
}

/** Inner: Admin access (tweak Admin role permissions) — Owner or Manager with Manager resource */
export function canViewAdminAccessTab(
  role: AppRole,
  get: (resource: string) => ResourceAccess | undefined,
): boolean {
  if (role !== "owner" && role !== "manager") return false;
  return get("manager")?.can_view === true;
}

/** Edit rules mirror view for now; Rates need Admin can_edit */
export function canEditRates(get: (resource: string) => ResourceAccess | undefined): boolean {
  return get("admin")?.can_edit === true;
}

export function canEditSetupTabs(get: (resource: string) => ResourceAccess | undefined): boolean {
  return get("manager")?.can_edit === true || get("admin")?.can_edit === true;
}

export function canEditCompanies(
  role: AppRole,
  get: (resource: string) => ResourceAccess | undefined,
): boolean {
  if (role === "owner" || role === "manager") return get("manager")?.can_edit === true;
  if (role === "admin") return get("admin")?.can_edit === true;
  return false;
}

export function canEditAdminAccess(
  role: AppRole,
  get: (resource: string) => ResourceAccess | undefined,
): boolean {
  if (role !== "owner" && role !== "manager") return false;
  return get("manager")?.can_edit === true;
}
