import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../../contexts/AuthContext";
import { canEditSetupTabs } from "../../../lib/managementVisibility";
import { supabase } from "../../../lib/supabase";
import type { AppRole } from "../../../types/app";
import "./CurrenciesTab.css";

type CompanyOpt = { id: string; name: string };

type RateRow = {
  id: string;
  company_id: string;
  currency_code: string;
  numeric_code: number;
  usd_reference_bundle: number;
  buy_usd: number;
  sell_usd: number;
};

function normalizeIso(raw: string): string {
  return raw.trim().toUpperCase().slice(0, 3);
}

export function CurrenciesTab() {
  const { getResource, session } = useAuth();
  const get = (r: string) => getResource(r);
  const canEdit = canEditSetupTabs(get);
  const creatorRole = session?.user.role ?? ("employee" as AppRole);
  const creatorCompanyId = session?.user.company_id ?? null;

  const [companies, setCompanies] = useState<CompanyOpt[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [rows, setRows] = useState<RateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [iso, setIso] = useState("");
  const [numericCode, setNumericCode] = useState("");
  const [usdBundle, setUsdBundle] = useState("1");
  const [buyUsd, setBuyUsd] = useState("");
  const [sellUsd, setSellUsd] = useState("");
  const [applyToAllCompanies, setApplyToAllCompanies] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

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

  const loadRates = useCallback(async () => {
    if (!supabase || !companyId) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: qerr } = await supabase
      .from("exchange_rate")
      .select("id, company_id, currency_code, numeric_code, usd_reference_bundle, buy_usd, sell_usd")
      .eq("company_id", companyId)
      .order("numeric_code");
    setLoading(false);
    if (qerr) {
      setError(qerr.message);
      return;
    }
    setRows(
      (data ?? []).map((r: Record<string, unknown>) => ({
        id: r.id as string,
        company_id: r.company_id as string,
        currency_code: r.currency_code as string,
        numeric_code: Number(r.numeric_code),
        usd_reference_bundle: Number(r.usd_reference_bundle),
        buy_usd: Number(r.buy_usd),
        sell_usd: Number(r.sell_usd),
      })),
    );
  }, [companyId]);

  useEffect(() => {
    void loadCompanies();
  }, [loadCompanies]);

  useEffect(() => {
    void loadRates();
  }, [loadRates]);

  const canApplyToAll = companyChoices.length > 1;

  useEffect(() => {
    if (!canApplyToAll) {
      setApplyToAllCompanies(false);
    }
  }, [canApplyToAll]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !supabase) return;

    const code = normalizeIso(iso);
    if (code.length !== 3) {
      setError("Currency must be a 3-letter ISO 4217 code (e.g. EUR, IQD).");
      setSuccessMsg(null);
      return;
    }
    const ncode = Number(numericCode);
    if (!Number.isInteger(ncode) || ncode <= 0) {
      setError("Numeric code must be a positive integer (e.g. USD=1, IQD=2).");
      setSuccessMsg(null);
      return;
    }
    const bundle = Number(usdBundle);
    const buy = Number(buyUsd);
    const sell = Number(sellUsd);
    if (!Number.isFinite(bundle) || bundle <= 0) {
      setError("USD reference bundle must be a positive number.");
      setSuccessMsg(null);
      return;
    }
    if (!Number.isFinite(buy) || !Number.isFinite(sell)) {
      setError("Enter numeric buy-USD and sell-USD values.");
      setSuccessMsg(null);
      return;
    }

    let targetCompanyIds: string[] = [];
    if (applyToAllCompanies && canApplyToAll) {
      targetCompanyIds = companyChoices.map((c) => c.id);
    } else {
      let cid = companyId;
      if (creatorRole === "admin" && creatorCompanyId) {
        cid = creatorCompanyId;
      }
      if (!cid) {
        setError("Select a company, or enable “all companies”.");
        setSuccessMsg(null);
        return;
      }
      targetCompanyIds = [cid];
    }

    setError(null);
    setSuccessMsg(null);

    let created = 0;
    let skippedDuplicate = 0;
    let lastErr: string | null = null;

    for (const compId of targetCompanyIds) {
      const { error: ierr } = await supabase.from("exchange_rate").insert({
        company_id: compId,
        currency_code: code,
        numeric_code: ncode,
        usd_reference_bundle: bundle,
        buy_usd: buy,
        sell_usd: sell,
      });
      if (ierr) {
        const dup =
          ierr.code === "23505" ||
          /duplicate key|unique constraint/i.test(ierr.message ?? "");
        if (dup) {
          skippedDuplicate += 1;
        } else {
          lastErr = ierr.message;
          break;
        }
      } else {
        created += 1;
      }
    }

    if (lastErr) {
      setError(lastErr);
      return;
    }

    if (created === 0 && skippedDuplicate > 0) {
      setError(
        "That rate already exists for every selected company (same ISO and USD bundle). Change ISO or bundle, or remove the existing row.",
      );
      return;
    }

    setSuccessMsg(
      skippedDuplicate > 0
        ? `Saved ${created} rate(s). Skipped ${skippedDuplicate} duplicate(s).`
        : `Saved ${created} rate(s).`,
    );
    setIso("");
    setNumericCode("");
    setUsdBundle("1");
    setBuyUsd("");
    setSellUsd("");
    void loadRates();
  }

  async function onDelete(id: string) {
    if (!canEdit || !supabase) return;
    const { error: derr } = await supabase.from("exchange_rate").delete().eq("id", id);
    if (derr) {
      setError(derr.message);
      return;
    }
    void loadRates();
  }

  const hideCompanyPicker =
    creatorRole === "admin" && creatorCompanyId !== null && companyChoices.length === 1;

  return (
    <section className="mgmt-tab currencies-tab">
      <h3 className="mgmt-tab__title">Currencies & rates</h3>
      <p className="mgmt-tab__text">
        Each row is <strong>per company</strong> and <strong>per currency</strong> (ISO). Use{" "}
        <strong>Apply to all companies</strong> to create the same rate for every company in one
        save. Values use a <strong>USD reference bundle</strong> with <strong>buy-USD</strong> and{" "}
        <strong>sell-USD</strong> legs.
      </p>

      {companies.length === 0 && (
        <p className="currencies-tab__warn">Create a company first under Companies.</p>
      )}

      {companies.length > 0 && !hideCompanyPicker && (
        <label className="currencies-tab__company-pick">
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
        <p className="currencies-tab__company-fixed">
          Company: <strong>{companyChoices[0]?.name ?? "—"}</strong>
        </p>
      )}

      {canEdit && companies.length > 0 && (applyToAllCompanies && canApplyToAll ? true : Boolean(companyId)) && (
        <form className="currencies-tab__form" onSubmit={(e) => void onCreate(e)}>
          <h4 className="currencies-tab__form-title">Add currency rate</h4>
          {canApplyToAll && (
            <label className="currencies-tab__check">
              <input
                type="checkbox"
                checked={applyToAllCompanies}
                onChange={(e) => setApplyToAllCompanies(e.target.checked)}
              />
              Apply to all companies ({companyChoices.length})
            </label>
          )}
          <div className="currencies-tab__fields">
            <label>
              ISO code
              <input
                value={iso}
                onChange={(e) => setIso(e.target.value)}
                placeholder="EUR"
                maxLength={3}
                disabled={!canEdit}
              />
            </label>
            <label>
              Numeric code
              <input
                type="number"
                step="1"
                min="1"
                value={numericCode}
                onChange={(e) => setNumericCode(e.target.value)}
                placeholder="1"
                title="Short numeric currency code used in exchange lines"
              />
            </label>
            <label>
              USD ref. bundle
              <input
                type="number"
                step="any"
                value={usdBundle}
                onChange={(e) => setUsdBundle(e.target.value)}
                title="USD notional size this row applies to (often 1)"
              />
            </label>
            <label>
              Buy-USD
              <input
                type="number"
                step="any"
                value={buyUsd}
                onChange={(e) => setBuyUsd(e.target.value)}
                placeholder="0.00"
              />
            </label>
            <label>
              Sell-USD
              <input
                type="number"
                step="any"
                value={sellUsd}
                onChange={(e) => setSellUsd(e.target.value)}
                placeholder="0.00"
              />
            </label>
            <button type="submit" className="app-button app-button--primary">
              Save rate
            </button>
          </div>
        </form>
      )}

      {error && <p className="currencies-tab__error">{error}</p>}
      {successMsg && <p className="currencies-tab__success">{successMsg}</p>}

      <div className="currencies-tab__table-wrap">
        <table className="currencies-tab__table">
          <thead>
            <tr>
              <th>No.</th>
              <th>ISO</th>
              <th>USD bundle</th>
              <th>Buy-USD</th>
              <th>Sell-USD</th>
              {canEdit && <th />}
            </tr>
          </thead>
          <tbody>
            {!companyId ? (
              <tr>
                <td colSpan={canEdit ? 6 : 5}>
                  Select a company to load rates.
                </td>
              </tr>
            ) : loading ? (
              <tr>
                <td colSpan={canEdit ? 6 : 5}>
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={canEdit ? 6 : 5}>
                  No rates for this company.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.numeric_code}</td>
                  <td>{r.currency_code}</td>
                  <td>{r.usd_reference_bundle}</td>
                  <td>{r.buy_usd}</td>
                  <td>{r.sell_usd}</td>
                  {canEdit && (
                    <td>
                      <button
                        type="button"
                        className="currencies-tab__del"
                        onClick={() => void onDelete(r.id)}
                      >
                        Remove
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
        <p className="currencies-tab__ro">View-only: Manager or Admin CanEdit required to change rates.</p>
      )}
    </section>
  );
}
