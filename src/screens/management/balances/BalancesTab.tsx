import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../../contexts/AuthContext";
import { canEditSetupTabs } from "../../../lib/managementVisibility";
import { supabase } from "../../../lib/supabase";
import { REALTIME_EVENTS, realtimeHub } from "../../../realtime/realtimeHub";
import type { AppRole } from "../../../types/app";
import "./BalancesTab.css";

type CompanyOpt = { id: string; name: string };

type BalanceRow = {
  company_id: string;
  currency_code: string;
  balance: number;
  updated_at: string;
};

function normalizeIso(raw: string): string {
  return raw.trim().toUpperCase().slice(0, 3);
}

export function BalancesTab() {
  const { getResource, session } = useAuth();
  const get = (r: string) => getResource(r);
  const canEdit = canEditSetupTabs(get);
  const creatorRole = session?.user.role ?? ("employee" as AppRole);
  const creatorCompanyId = session?.user.company_id ?? null;

  const [companies, setCompanies] = useState<CompanyOpt[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [rows, setRows] = useState<BalanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const [newIso, setNewIso] = useState("");
  const [newBalance, setNewBalance] = useState("0");

  const companyChoices = useMemo(() => {
    if (creatorRole === "admin" && creatorCompanyId) {
      return companies.filter((c) => c.id === creatorCompanyId);
    }
    return companies;
  }, [companies, creatorRole, creatorCompanyId]);

  useEffect(() => {
    if (companyChoices.length === 1 && !companyId) {
      setCompanyId(companyChoices[0].id);
    }
  }, [companyChoices, companyId]);

  const loadCompanies = useCallback(async () => {
    if (!supabase) return;
    const { data, error: qerr } = await supabase.from("company").select("id, name").order("name");
    if (qerr) {
      console.error(qerr);
      return;
    }
    setCompanies((data ?? []) as CompanyOpt[]);
  }, []);

  const loadBalances = useCallback(async () => {
    if (!supabase || !companyId) {
      setRows([]);
      setDrafts({});
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: qerr } = await supabase
      .from("company_currency_balance")
      .select("company_id, currency_code, balance, updated_at")
      .eq("company_id", companyId)
      .order("currency_code");
    setLoading(false);
    if (qerr) {
      setError(qerr.message);
      return;
    }
    const list = (data ?? []) as BalanceRow[];
    setRows(list);
    const d: Record<string, string> = {};
    for (const r of list) {
      d[r.currency_code] = String(r.balance);
    }
    setDrafts(d);
  }, [companyId]);

  useEffect(() => {
    void loadCompanies();
  }, [loadCompanies]);

  useEffect(() => {
    void loadBalances();
  }, [loadBalances]);

  useEffect(() => {
    const h = () => void loadBalances();
    realtimeHub.addEventListener(REALTIME_EVENTS.balancesRefresh, h);
    return () => realtimeHub.removeEventListener(REALTIME_EVENTS.balancesRefresh, h);
  }, [loadBalances]);

  function setDraft(code: string, value: string) {
    setDrafts((prev) => ({ ...prev, [code]: value }));
  }

  async function saveRow(currencyCode: string) {
    if (!canEdit || !supabase || !companyId) return;
    const raw = drafts[currencyCode];
    const v = Number(raw);
    if (!Number.isFinite(v)) {
      setError("Balance must be a number.");
      return;
    }
    setError(null);
    const { error: uerr } = await supabase
      .from("company_currency_balance")
      .update({ balance: v, updated_at: new Date().toISOString() })
      .eq("company_id", companyId)
      .eq("currency_code", currencyCode);
    if (uerr) {
      setError(uerr.message);
      return;
    }
    void loadBalances();
  }

  async function addCurrency(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !supabase) return;
    let cid = companyId;
    if (creatorRole === "admin" && creatorCompanyId) {
      cid = creatorCompanyId;
    }
    if (!cid) {
      setError("Select a company.");
      return;
    }
    const code = normalizeIso(newIso);
    if (code.length !== 3) {
      setError("Use a 3-letter ISO currency code.");
      return;
    }
    const b = Number(newBalance);
    if (!Number.isFinite(b)) {
      setError("Enter a numeric balance.");
      return;
    }
    setError(null);
    const { error: ierr } = await supabase.from("company_currency_balance").insert({
      company_id: cid,
      currency_code: code,
      balance: b,
    });
    if (ierr) {
      setError(ierr.message);
      return;
    }
    setNewIso("");
    setNewBalance("0");
    void loadBalances();
  }

  const hideCompanyPicker =
    creatorRole === "admin" && creatorCompanyId !== null && companyChoices.length === 1;

  return (
    <section className="mgmt-tab balances-tab">
      <h3 className="mgmt-tab__title">Company balances</h3>
      <p className="mgmt-tab__text">
        Each company holds a separate treasury balance per currency. Rows are created when you add
        rates (Currencies) or when you add a line here. New companies get a <strong>USD</strong> line
        at zero until you add amounts or other currencies.
      </p>

      {companies.length === 0 && (
        <p className="balances-tab__warn">Create a company first under Companies.</p>
      )}

      {companies.length > 0 && !hideCompanyPicker && (
        <label className="balances-tab__company-pick">
          Company
          <select value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="">—</option>
            {companyChoices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {hideCompanyPicker && (
        <p className="balances-tab__company-fixed">
          Company: <strong>{companyChoices[0]?.name ?? "—"}</strong>
        </p>
      )}

      {canEdit && companies.length > 0 && companyId && (
        <form className="balances-tab__form" onSubmit={(e) => void addCurrency(e)}>
          <h4 className="balances-tab__form-title">Add currency line</h4>
          <div className="balances-tab__fields">
            <label>
              ISO
              <input
                value={newIso}
                onChange={(e) => setNewIso(e.target.value)}
                maxLength={3}
                placeholder="EUR"
              />
            </label>
            <label>
              Balance
              <input
                type="number"
                step="any"
                value={newBalance}
                onChange={(e) => setNewBalance(e.target.value)}
              />
            </label>
            <button type="submit" className="app-button app-button--primary">
              Add
            </button>
          </div>
        </form>
      )}

      {error && <p className="balances-tab__error">{error}</p>}

      <div className="balances-tab__table-wrap">
        <table className="balances-tab__table">
          <thead>
            <tr>
              <th>Currency</th>
              <th>Balance</th>
              <th>Updated</th>
              {canEdit && <th />}
            </tr>
          </thead>
          <tbody>
            {!companyId ? (
              <tr>
                <td colSpan={canEdit ? 4 : 3}>
                  Select a company.
                </td>
              </tr>
            ) : loading ? (
              <tr>
                <td colSpan={canEdit ? 4 : 3}>
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={canEdit ? 4 : 3}>
                  No balances yet — add a rate or a line above.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.currency_code}>
                  <td>{r.currency_code}</td>
                  <td>
                    {canEdit ? (
                      <input
                        className="balances-tab__input"
                        type="number"
                        step="any"
                        value={drafts[r.currency_code] ?? ""}
                        onChange={(e) => setDraft(r.currency_code, e.target.value)}
                      />
                    ) : (
                      r.balance.toFixed(2)
                    )}
                  </td>
                  <td className="balances-tab__muted">
                    {new Date(r.updated_at).toLocaleString()}
                  </td>
                  {canEdit && (
                    <td>
                      <button
                        type="button"
                        className="app-button"
                        onClick={() => void saveRow(r.currency_code)}
                      >
                        Save
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!canEdit && (
        <p className="balances-tab__ro">View-only: Manager or Admin CanEdit required to edit.</p>
      )}
    </section>
  );
}
