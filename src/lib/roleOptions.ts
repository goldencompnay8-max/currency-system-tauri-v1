import type { AppRole } from "../types/app";

/** Roles a signed-in user may assign when creating staff */
export function creatableRoles(creator: AppRole): AppRole[] {
  switch (creator) {
    case "owner":
      return ["admin", "manager", "employee"];
    case "manager":
      return ["admin", "employee"];
    case "admin":
      return ["employee"];
    default:
      return [];
  }
}
