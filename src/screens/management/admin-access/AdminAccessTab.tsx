import { useAuth } from "../../../contexts/AuthContext";
import { canEditAdminAccess } from "../../../lib/managementVisibility";
import "./AdminAccessTab.css";

export function AdminAccessTab() {
  const { getResource, session } = useAuth();
  const role = session?.user.role ?? "employee";
  const get = (r: string) => getResource(r);
  const canEdit = canEditAdminAccess(role, get);

  return (
    <section className="mgmt-tab admin-access-tab">
      <h3 className="mgmt-tab__title">Admin access</h3>
      <p className="mgmt-tab__text">
        Only Owner or Manager: tweak the Admin role’s CanView/CanEdit per resource in the DB. If the
        signed-in Admin saves here, refresh their in-memory permissions from the grid when wired.
      </p>
      <div className={`mgmt-tab__body ${!canEdit ? "mgmt-tab__body--readonly" : ""}`}>
        <p className="mgmt-tab__placeholder">
          Permission matrix for Admin role — {canEdit ? "editable" : "view-only"}.
        </p>
      </div>
    </section>
  );
}
