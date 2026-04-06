import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import {
  canViewAdminAccessTab,
  canViewCompaniesTab,
  canViewRatesTab,
  canViewSetupTabs,
} from "../../lib/managementVisibility";
import { CompaniesTab } from "./companies/CompaniesTab";
import { CurrenciesTab } from "./currencies/CurrenciesTab";
import { UsersTab } from "./users/UsersTab";
import { BalancesTab } from "./balances/BalancesTab";
import { CashierShiftTab } from "./shifts/CashierShiftTab";
import { RatesTab } from "./rates/RatesTab";
import { AdminAccessTab } from "./admin-access/AdminAccessTab";
import "./ManagementScreen.css";

type InnerId = "companies" | "currencies" | "users" | "balances" | "shifts" | "rates" | "admin_access";

type InnerDef = {
  id: InnerId;
  label: string;
  visible: boolean;
};

export function ManagementScreen() {
  const { session, getResource } = useAuth();
  const role = session?.user.role ?? "employee";

  const get = useMemo(() => (r: string) => getResource(r), [getResource]);

  const inners = useMemo<InnerDef[]>(() => {
    const companies = canViewCompaniesTab(role, get);
    const setup = canViewSetupTabs(get);
    const rates = canViewRatesTab(get);
    const adminAccess = canViewAdminAccessTab(role, get);
    return [
      { id: "companies", label: "Companies", visible: companies },
      { id: "currencies", label: "Currencies", visible: setup },
      { id: "users", label: "Users", visible: setup },
      { id: "balances", label: "Balances", visible: setup },
      { id: "shifts", label: "Shifts", visible: setup },
      { id: "rates", label: "Rates", visible: rates },
      { id: "admin_access", label: "Admin access", visible: adminAccess },
    ];
  }, [role, get]);

  const visible = useMemo(() => inners.filter((x) => x.visible), [inners]);

  const [active, setActive] = useState<InnerId | null>(null);

  useEffect(() => {
    if (visible.length === 0) {
      setActive(null);
      return;
    }
    setActive((cur) => {
      if (cur && visible.some((v) => v.id === cur)) return cur;
      return visible[0].id;
    });
  }, [visible]);

  return (
    <div className="management">
      <p className="management__lead">
        Back office: inner tabs follow Manager vs Admin resource scopes. Source of truth:{" "}
        <code>public.role_permission</code>.
      </p>

      {visible.length === 0 ? (
        <p className="management__empty">No management sections visible for this role.</p>
      ) : (
        <>
          <nav className="management__tabs" aria-label="Management sections">
            {visible.map((t) => (
              <button
                key={t.id}
                type="button"
                className={
                  t.id === active
                    ? "management__tab management__tab--active"
                    : "management__tab"
                }
                onClick={() => setActive(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <div className="management__panel">
            {active === "companies" && <CompaniesTab />}
            {active === "currencies" && <CurrenciesTab />}
            {active === "users" && <UsersTab />}
            {active === "balances" && <BalancesTab />}
            {active === "shifts" && <CashierShiftTab />}
            {active === "rates" && <RatesTab />}
            {active === "admin_access" && <AdminAccessTab />}
          </div>
        </>
      )}
    </div>
  );
}
