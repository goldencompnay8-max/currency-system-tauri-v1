import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { RESOURCE } from "../../lib/permissions";
import { supabase } from "../../lib/supabase";
import { emitRealtime, REALTIME_EVENTS, realtimeHub } from "../../realtime/realtimeHub";
import "./WalletsScreen.css";

type Row = {
  id: string;
  app_user_id: string;
  currency_code: string;
  amount: number;
  display_name: string;
};

type UserOpt = { id: string; display_name: string };

type BalanceEntryRow = {
  id: string;
  currency_code: string;
  amount: number;
  created_at: string;
  created_by_app_user_id: string;
  added_by_name: string;
};

export function WalletsScreen() {
  const { session, canEdit } = useAuth();
  const role = session?.user.role;
  const canEditWallets = canEdit(RESOURCE.wallets);

  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [userOptions, setUserOptions] = useState<UserOpt[]>([]);
  const [formUserId, setFormUserId] = useState("");
  const [formCurrency, setFormCurrency] = useState("");
  const [companyCurrencies, setCompanyCurrencies] = useState<string[]>([]);
  const [currenciesLoading, setCurrenciesLoading] = useState(false);
  const [formAmount, setFormAmount] = useState("0");
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formOk, setFormOk] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [saveBusy, setSaveBusy] = useState(false);

  const [balanceEntries, setBalanceEntries] = useState<BalanceEntryRow[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(false);

  const scopeLabel = useMemo(() => {
    if (role === "employee") return "Your wallets — add a row per currency you want to track.";
    if (role === "admin") {
      return session?.user.company_id
        ? "Company users — add or adjust balances per currency."
        : "Company not set on your user — showing all wallets (assign company_id for scoping).";
    }
    return "All users (Manager / Owner) — add or adjust balances per currency.";
  }, [role, session?.user.company_id]);

  const loadUserOptions = useCallback(async () => {
    if (!supabase || !session || role === "employee") {
      setUserOptions([]);
      return;
    }
    let q = supabase.from("app_user").select("id, display_name").order("display_name");
    if (role === "admin" && session.user.company_id) {
      q = q.eq("company_id", session.user.company_id);
    }
    const { data, error } = await q;
    if (error) {
      console.error(error);
      return;
    }
    const opts = (data ?? []) as UserOpt[];
    setUserOptions(opts);
    setFormUserId((prev) => {
      if (prev && opts.some((o) => o.id === prev)) return prev;
      return opts[0]?.id ?? "";
    });
  }, [session, role]);

  /** Currencies available for the wallet owner’s company (from `exchange_rate`). */
  const loadCompanyCurrencies = useCallback(async () => {
    if (!supabase || !session) {
      setCompanyCurrencies([]);
      return;
    }
    setCurrenciesLoading(true);
    let companyId: string | null = null;

    if (role === "employee") {
      companyId = session.user.company_id ?? null;
    } else {
      const targetUserId = formUserId || userOptions[0]?.id;
      if (!targetUserId) {
        setCompanyCurrencies([]);
        setCurrenciesLoading(false);
        return;
      }
      const { data: urow, error: uerr } = await supabase
        .from("app_user")
        .select("company_id")
        .eq("id", targetUserId)
        .maybeSingle();
      if (uerr) {
        console.error(uerr);
        setCompanyCurrencies([]);
        setCurrenciesLoading(false);
        return;
      }
      companyId = (urow?.company_id as string | null) ?? null;
    }

    if (!companyId) {
      setCompanyCurrencies([]);
      setCurrenciesLoading(false);
      return;
    }

    const { data: rates, error: rerr } = await supabase
      .from("exchange_rate")
      .select("currency_code")
      .eq("company_id", companyId);
    setCurrenciesLoading(false);
    if (rerr) {
      console.error(rerr);
      setCompanyCurrencies([]);
      return;
    }
    const codes = [
      ...new Set((rates ?? []).map((r: { currency_code: string }) => r.currency_code)),
    ].sort();
    setCompanyCurrencies(codes);
  }, [session, role, formUserId, userOptions]);

  useEffect(() => {
    void loadCompanyCurrencies();
  }, [loadCompanyCurrencies]);

  useEffect(() => {
    setFormCurrency((prev) => {
      if (prev && companyCurrencies.includes(prev)) return prev;
      return companyCurrencies[0] ?? "";
    });
  }, [companyCurrencies]);

  const load = useCallback(async () => {
    if (!supabase || !session) return;
    setLoading(true);

    let wbQuery = supabase
      .from("wallet_balance")
      .select("id, app_user_id, currency_code, amount")
      .order("currency_code");

    if (role === "employee") {
      wbQuery = wbQuery.eq("app_user_id", session.user.id);
    } else if (role === "admin" && session.user.company_id) {
      const { data: peers, error: peerErr } = await supabase
        .from("app_user")
        .select("id")
        .eq("company_id", session.user.company_id);
      if (peerErr) {
        console.error(peerErr);
        setLoading(false);
        return;
      }
      const ids = (peers ?? []).map((p: { id: string }) => p.id);
      if (ids.length === 0) {
        setRows([]);
        setLoading(false);
        return;
      }
      wbQuery = wbQuery.in("app_user_id", ids);
    }

    const { data: wb, error } = await wbQuery;
    if (error) {
      console.error(error);
      setLoading(false);
      return;
    }

    const balances = (wb ?? []) as Omit<Row, "display_name">[];
    const userIds = [...new Set(balances.map((b) => b.app_user_id))];
    let names = new Map<string, string>();
    if (userIds.length > 0) {
      const { data: users, error: uerr } = await supabase
        .from("app_user")
        .select("id, display_name")
        .in("id", userIds);
      if (!uerr && users) {
        names = new Map(users.map((u: { id: string; display_name: string }) => [u.id, u.display_name]));
      }
    }

    setRows(
      balances.map((b) => ({
        ...b,
        amount: Number(b.amount),
        display_name: names.get(b.app_user_id) ?? b.app_user_id.slice(0, 8) + "…",
      })),
    );
    setLoading(false);
  }, [session, role]);

  const loadBalanceEntries = useCallback(async () => {
    if (!supabase || !session || role === "employee" || !formUserId) {
      setBalanceEntries([]);
      return;
    }
    setEntriesLoading(true);
    const { data, error } = await supabase
      .from("wallet_balance_entry")
      .select("id, currency_code, amount, created_at, created_by_app_user_id")
      .eq("app_user_id", formUserId)
      .order("created_at", { ascending: false })
      .limit(400);
    setEntriesLoading(false);
    if (error) {
      console.error(error);
      setBalanceEntries([]);
      return;
    }
    const raw = (data ?? []) as Array<{
      id: string;
      currency_code: string;
      amount: string | number;
      created_at: string;
      created_by_app_user_id: string;
    }>;
    const byIds = [...new Set(raw.map((r) => r.created_by_app_user_id))];
    let nameBy = new Map<string, string>();
    if (byIds.length > 0) {
      const { data: users } = await supabase.from("app_user").select("id, display_name").in("id", byIds);
      nameBy = new Map((users ?? []).map((u: { id: string; display_name: string }) => [u.id, u.display_name]));
    }
    setBalanceEntries(
      raw.map((r) => ({
        id: r.id,
        currency_code: r.currency_code,
        amount: Number(r.amount),
        created_at: r.created_at,
        created_by_app_user_id: r.created_by_app_user_id,
        added_by_name: nameBy.get(r.created_by_app_user_id) ?? "—",
      })),
    );
  }, [session, role, formUserId]);

  useEffect(() => {
    void loadUserOptions();
  }, [loadUserOptions]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadBalanceEntries();
  }, [loadBalanceEntries]);

  useEffect(() => {
    const handler = () => void load();
    realtimeHub.addEventListener(REALTIME_EVENTS.walletsRefresh, handler);
    return () => realtimeHub.removeEventListener(REALTIME_EVENTS.walletsRefresh, handler);
  }, [load]);

  function canEditRow(r: Row): boolean {
    if (!canEditWallets || !session) return false;
    if (role === "employee") return r.app_user_id === session.user.id;
    return true;
  }

  async function onAddWallet(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setFormOk(null);
    if (!canEditWallets || !supabase || !session) return;

    const code = formCurrency.trim().toUpperCase();
    if (!code || !companyCurrencies.includes(code)) {
      setFormError("Choose a currency that exists for this company in Management → Currencies.");
      return;
    }
    const amt = Number(formAmount);
    if (!Number.isFinite(amt)) {
      setFormError("Amount must be a number.");
      return;
    }

    const targetUserId = role === "employee" ? session.user.id : formUserId;
    if (!targetUserId) {
      setFormError("Select a user.");
      return;
    }

    setFormBusy(true);

    if (role !== "employee") {
      if (amt <= 0) {
        setFormError("Enter a positive amount to add.");
        setFormBusy(false);
        return;
      }
      const { data: existing, error: qerr } = await supabase
        .from("wallet_balance")
        .select("id, amount")
        .eq("app_user_id", targetUserId)
        .eq("currency_code", code)
        .maybeSingle();
      if (qerr) {
        setFormError(qerr.message);
        setFormBusy(false);
        return;
      }

      const prevAmount = existing ? Number(existing.amount) : null;
      let insertedWalletId: string | null = null;

      if (!existing) {
        const { data: insRow, error: insErr } = await supabase
          .from("wallet_balance")
          .insert({
            app_user_id: targetUserId,
            currency_code: code,
            amount: amt,
          })
          .select("id")
          .single();
        if (insErr || !insRow) {
          setFormError(insErr?.message || "Could not create wallet row.");
          setFormBusy(false);
          return;
        }
        insertedWalletId = insRow.id;
      } else {
        const next = prevAmount! + amt;
        const { error: uerr } = await supabase
          .from("wallet_balance")
          .update({ amount: next, updated_at: new Date().toISOString() })
          .eq("id", existing.id);
        if (uerr) {
          setFormError(uerr.message);
          setFormBusy(false);
          return;
        }
      }

      const { error: entErr } = await supabase.from("wallet_balance_entry").insert({
        app_user_id: targetUserId,
        currency_code: code,
        amount: amt,
        created_by_app_user_id: session.user.id,
      });
      if (entErr) {
        if (insertedWalletId) {
          await supabase.from("wallet_balance").delete().eq("id", insertedWalletId);
        } else if (existing && prevAmount !== null) {
          await supabase
            .from("wallet_balance")
            .update({ amount: prevAmount, updated_at: new Date().toISOString() })
            .eq("id", existing.id);
        }
        setFormError(entErr.message || "Could not save history line; wallet left unchanged.");
        setFormBusy(false);
        void load();
        return;
      }

      setFormOk(`Added ${amt.toFixed(2)} ${code} — new line saved with time.`);
      setFormAmount("0");
      setFormBusy(false);
      emitRealtime(REALTIME_EVENTS.walletsRefresh);
      void load();
      void loadBalanceEntries();
      return;
    }

    const { error: insErr } = await supabase.from("wallet_balance").insert({
      app_user_id: targetUserId,
      currency_code: code,
      amount: amt,
    });

    setFormBusy(false);
    if (insErr) {
      const msg = insErr.message ?? "";
      if (insErr.code === "23505" || /duplicate|unique/i.test(msg)) {
        setFormError(`A wallet for ${code} already exists for that user.`);
      } else {
        setFormError(msg || "Could not add wallet.");
      }
      return;
    }

    setFormOk(`Added ${code} wallet.`);
    setFormAmount("0");
    emitRealtime(REALTIME_EVENTS.walletsRefresh);
    void load();
  }

  function startEdit(r: Row) {
    setEditingId(r.id);
    setEditDraft(r.amount.toFixed(2));
  }

  function cancelEdit() {
    setEditingId(null);
    setEditDraft("");
  }

  async function saveEdit(rowId: string) {
    if (!canEditWallets || !supabase) return;
    const v = Number(editDraft);
    if (!Number.isFinite(v)) {
      setFormError("Amount must be a number.");
      return;
    }
    setFormError(null);
    setSaveBusy(true);
    const { error: uerr } = await supabase
      .from("wallet_balance")
      .update({ amount: v, updated_at: new Date().toISOString() })
      .eq("id", rowId);
    setSaveBusy(false);
    if (uerr) {
      setFormError(uerr.message);
      return;
    }
    setEditingId(null);
    setEditDraft("");
    emitRealtime(REALTIME_EVENTS.walletsRefresh);
    void load();
  }

  const showUserPicker = role !== "employee" && userOptions.length > 0;

  const tableColSpan = useMemo(() => {
    let n = 2;
    if (role !== "employee") n += 1;
    if (canEditWallets) n += 1;
    return n;
  }, [role, canEditWallets]);

  return (
    <div className="wallets">
      <div className="wallets__bar">
        <span className="wallets__scope">{scopeLabel}</span>
        <button type="button" className="app-button" onClick={() => void load()} disabled={loading}>
          Refresh
        </button>
      </div>

      {canEditWallets && (
        <form className="wallets__form" onSubmit={onAddWallet}>
          <div className="wallets__form-title">
            {role === "employee" ? "Add currency wallet" : "Add balance (any user)"}
          </div>
          {role !== "employee" && (
            <p className="wallets__form-lead">
              Each add creates a new line with the time of adding and increases the total for that currency.
            </p>
          )}
          <div className="wallets__form-row">
            {showUserPicker && (
              <label className="wallets__field">
                User
                <select
                  value={formUserId}
                  onChange={(e) => setFormUserId(e.target.value)}
                  disabled={formBusy}
                >
                  {userOptions.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.display_name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="wallets__field">
              Currency
              <select
                value={formCurrency}
                onChange={(e) => setFormCurrency(e.target.value)}
                disabled={formBusy || currenciesLoading || companyCurrencies.length === 0}
              >
                {companyCurrencies.length === 0 ? (
                  <option value="">— none —</option>
                ) : (
                  companyCurrencies.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))
                )}
              </select>
            </label>
            <label className="wallets__field">
              {role === "employee" ? "Balance" : "Amount to add"}
              <input
                type="text"
                inputMode="decimal"
                value={formAmount}
                onChange={(e) => setFormAmount(e.target.value)}
                disabled={formBusy}
              />
            </label>
            <button
              type="submit"
              className="app-button app-button--primary"
              disabled={formBusy || currenciesLoading || companyCurrencies.length === 0 || !formCurrency}
            >
              {formBusy ? "Adding…" : "Add"}
            </button>
          </div>
          {currenciesLoading && (
            <p className="wallets__msg wallets__msg--muted">Loading currencies…</p>
          )}
          {!currenciesLoading && companyCurrencies.length === 0 && canEditWallets && (
            <p className="wallets__msg wallets__msg--muted">
              No currencies in the database for this company yet. Define them under Management →
              Currencies (exchange rates).
            </p>
          )}
          {formError && <p className="wallets__msg wallets__msg--error">{formError}</p>}
          {formOk && <p className="wallets__msg wallets__msg--ok">{formOk}</p>}
        </form>
      )}

      {role !== "employee" && canEditWallets && showUserPicker && formUserId && (
        <div className="wallets__entries">
          <div className="wallets__entries-head">
            <h3 className="wallets__entries-title">Balance additions</h3>
            <span className="wallets__entries-sub">
              Lines with time for the selected user (manager / admin adds).
            </span>
          </div>
          <div className="wallets__table-wrap">
            <table className="wallets__table wallets__table--entries">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Currency</th>
                  <th>Amount added</th>
                  <th>Added by</th>
                </tr>
              </thead>
              <tbody>
                {entriesLoading ? (
                  <tr>
                    <td colSpan={4}>Loading…</td>
                  </tr>
                ) : balanceEntries.length === 0 ? (
                  <tr>
                    <td colSpan={4}>No balance lines yet for this user.</td>
                  </tr>
                ) : (
                  balanceEntries.map((e) => (
                    <tr key={e.id}>
                      <td className="wallets__time">{new Date(e.created_at).toLocaleString()}</td>
                      <td>{e.currency_code}</td>
                      <td>{e.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
                      <td>{e.added_by_name}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <h3 className="wallets__section-title">Current wallet totals</h3>

      <div className="wallets__table-wrap">
        <table className="wallets__table">
          <thead>
            <tr>
              {role !== "employee" && <th>Owner</th>}
              <th>Currency</th>
              <th>Amount</th>
              {canEditWallets && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={tableColSpan}>Loading…</td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={tableColSpan}>
                  No wallet rows yet. {canEditWallets ? "Add a currency above." : ""}
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  {role !== "employee" && <td>{r.display_name}</td>}
                  <td>{r.currency_code}</td>
                  <td>
                    {editingId === r.id ? (
                      <input
                        className="wallets__amount-input"
                        type="text"
                        inputMode="decimal"
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        disabled={saveBusy}
                        aria-label={`Amount for ${r.currency_code}`}
                      />
                    ) : (
                      r.amount.toFixed(2)
                    )}
                  </td>
                  {canEditWallets && (
                    <td className="wallets__actions">
                      {canEditRow(r) &&
                        (editingId === r.id ? (
                          <>
                            <button
                              type="button"
                              className="app-button app-button--small"
                              onClick={() => void saveEdit(r.id)}
                              disabled={saveBusy}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="app-button app-button--small"
                              onClick={cancelEdit}
                              disabled={saveBusy}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="app-button app-button--small"
                            onClick={() => startEdit(r)}
                          >
                            Edit
                          </button>
                        ))}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
