import { useAuth } from "../../../contexts/AuthContext";
import { canEditRates } from "../../../lib/managementVisibility";
import "./RatesTab.css";

export function RatesTab() {
  const { getResource } = useAuth();
  const get = (r: string) => getResource(r);
  const canEdit = canEditRates(get);

  return (
    <section className="mgmt-tab rates-tab">
      <h3 className="mgmt-tab__title">Rates</h3>
      <p className="mgmt-tab__text">
        Company rate maintenance. Requires Admin resource view; edit requires Admin CanEdit. Company
        Admin users are scoped to their company in the repository (cannot edit another company’s
        rates).
      </p>
      <div className={`mgmt-tab__body ${!canEdit ? "mgmt-tab__body--readonly" : ""}`}>
        <p className="mgmt-tab__placeholder">
          USD-based quotes — {canEdit ? "editable" : "view-only"}.
        </p>
      </div>
    </section>
  );
}
