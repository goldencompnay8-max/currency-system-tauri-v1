import { useEffect, useMemo, useState, type ComponentType } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { RESOURCE } from "../../lib/permissions";
import { supabaseHostLabel } from "../../lib/dbLabel";
import { EmployeeExchangeScreen } from "../employee-exchange/EmployeeExchangeScreen";
import { TransfersScreen } from "../transfers/TransfersScreen";
import { WalletsScreen } from "../wallets/WalletsScreen";
import { ManagementScreen } from "../management/ManagementScreen";
import { ReportsScreen } from "../reports/ReportsScreen";
import { TransactionsScreen } from "../transactions/TransactionsScreen";
import "./MainShell.css";

type TabId = "exchange" | "transactions" | "transfers" | "wallets" | "management" | "reports";

type TabDef = {
  id: TabId;
  label: string;
  visible: (ctx: { canView: (r: string) => boolean; forcedExchange: boolean }) => boolean;
  Screen: ComponentType;
};

const TABS: TabDef[] = [
  {
    id: "exchange",
    label: "Employee exchange",
    visible: ({ canView, forcedExchange }) => forcedExchange || canView(RESOURCE.exchange),
    Screen: EmployeeExchangeScreen,
  },
  {
    id: "transactions",
    label: "Transactions",
    visible: ({ canView, forcedExchange }) => forcedExchange || canView(RESOURCE.exchange),
    Screen: TransactionsScreen,
  },
  {
    id: "transfers",
    label: "Transfers",
    visible: ({ canView }) => canView(RESOURCE.transfers),
    Screen: TransfersScreen,
  },
  {
    id: "wallets",
    label: "Wallets",
    visible: ({ canView }) => canView(RESOURCE.wallets),
    Screen: WalletsScreen,
  },
  {
    id: "management",
    label: "Management",
    visible: ({ canView }) => canView(RESOURCE.manager) || canView(RESOURCE.admin),
    Screen: ManagementScreen,
  },
  {
    id: "reports",
    label: "Reports",
    visible: ({ canView }) => canView(RESOURCE.reports),
    Screen: ReportsScreen,
  },
];

export function MainShell() {
  const { session, logout, canView, forcedExchange } = useAuth();
  const dbLabel = supabaseHostLabel(import.meta.env.VITE_SUPABASE_URL);

  const visibleTabs = useMemo(
    () => TABS.filter((t) => t.visible({ canView, forcedExchange })),
    [canView, forcedExchange],
  );

  const [activeId, setActiveId] = useState<TabId | null>(null);

  useEffect(() => {
    if (visibleTabs.length === 0) {
      setActiveId(null);
      return;
    }
    setActiveId((current) => {
      if (current && visibleTabs.some((t) => t.id === current)) return current;
      return visibleTabs[0].id;
    });
  }, [visibleTabs]);

  const active = visibleTabs.find((t) => t.id === activeId);
  const ActiveScreen = active?.Screen;

  return (
    <div className="main-shell">
      <header className="main-shell__header">
        <div className="main-shell__brand">
          <span className="main-shell__product">Currency System</span>
          <span className="main-shell__user">
            {session?.user.display_name} · {session?.user.role}
          </span>
          <span className="main-shell__db" title="Supabase API host">
            DB: {dbLabel}
          </span>
        </div>
        <button type="button" className="main-shell__logout" onClick={logout}>
          Sign out
        </button>
      </header>

      {visibleTabs.length === 0 ? (
        <div className="main-shell__empty">
          <p>No tabs available. Add CanView permissions in</p>
          <code>public.role_permission</code>
          <button type="button" className="app-button" onClick={logout}>
            Sign out
          </button>
        </div>
      ) : (
        <>
          {forcedExchange && (
            <div className="main-shell__banner" role="status">
              No resource grants <strong>CanView</strong> — showing Employee exchange only until an
              administrator updates <code>role_permission</code>.
            </div>
          )}
          <nav className="main-shell__tabs" aria-label="Main sections">
            {visibleTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                className={
                  t.id === activeId ? "main-shell__tab main-shell__tab--active" : "main-shell__tab"
                }
                onClick={() => setActiveId(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <main className="main-shell__body">
            {ActiveScreen ? <ActiveScreen /> : null}
          </main>
        </>
      )}
    </div>
  );
}
