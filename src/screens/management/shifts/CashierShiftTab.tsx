import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../../contexts/AuthContext";
import { canEditSetupTabs } from "../../../lib/managementVisibility";
import { supabase } from "../../../lib/supabase";
import { emitRealtime, REALTIME_EVENTS, realtimeHub } from "../../../realtime/realtimeHub";
import type { AppRole } from "../../../types/app";
import "./CashierShiftTab.css";

type UserOpt = { id: string; display_name: string; company_id: string | null };

type OpenShiftRow = {
  id: string;
  app_user_id: string;
  started_at: string;
  display_name: string;
};

export function CashierShiftTab() {
  const { getResource, session } = useAuth();
  const get = (r: string) => getResource(r);
  const canEdit = canEditSetupTabs(get);
  const creatorRole = session?.user.role ?? ("employee" as AppRole);
  const creatorCompanyId = session?.user.company_id ?? null;

  const [users, setUsers] = useState<UserOpt[]>([]);
  const [userId, setUserId] = useState("");
  const [currencies, setCurrencies] = useState<string[]>([]);
  const [openingDraft, setOpeningDraft] = useState<Record<string, string>>({});
  const [openShifts, setOpenShifts] = useState<OpenShiftRow[]>([]);
  /** For each open shift, which user receives the drawer when ending (handover). */
  const [handoverToId, setHandoverToId] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const companyId = useMemo(() => {
    if (creatorRole === "admin" && creatorCompanyId) return creatorCompanyId;
    if (session?.user.company_id) return session.user.company_id;
    return null;
  }, [creatorRole, creatorCompanyId, session?.user.company_id]);

  const loadUsers = useCallback(async () => {
    if (!supabase || !companyId) {
      setUsers([]);
      return;
    }
    const { data, error: qerr } = await supabase
      .from("app_user")
      .select("id, display_name, company_id")
      .eq("company_id", companyId)
      .eq("active", true)
      .order("display_name");
    if (qerr) {
      console.error(qerr);
      return;
    }
    const list = (data ?? []) as UserOpt[];
    setUsers(list);
    setUserId((prev) => (prev && list.some((u) => u.id === prev) ? prev : list[0]?.id ?? ""));
  }, [companyId]);

  const loadCurrencies = useCallback(async () => {
    if (!supabase || !companyId) {
      setCurrencies([]);
      return;
    }
    const { data, error: qerr } = await supabase
      .from("exchange_rate")
      .select("currency_code")
      .eq("company_id", companyId);
    if (qerr) {
      console.error(qerr);
      return;
    }
    const codes = [...new Set((data ?? []).map((r: { currency_code: string }) => r.currency_code))].sort();
    setCurrencies(codes);
    setOpeningDraft((prev) => {
      const next = { ...prev };
      for (const c of codes) {
        if (next[c] === undefined) next[c] = "0";
      }
      return next;
    });
  }, [companyId]);

  const loadOpenShifts = useCallback(async () => {
    if (!supabase || !companyId) {
      setOpenShifts([]);
      return;
    }
    const { data: shifts, error: serr } = await supabase
      .from("cashier_shift")
      .select("id, app_user_id, started_at")
      .eq("company_id", companyId)
      .is("ended_at", null)
      .order("started_at", { ascending: false });
    if (serr) {
      console.error(serr);
      setOpenShifts([]);
      return;
    }
    const rows = shifts ?? [];
    const ids = [...new Set(rows.map((r: { app_user_id: string }) => r.app_user_id))];
    if (ids.length === 0) {
      setOpenShifts([]);
      return;
    }
    const { data: names } = await supabase.from("app_user").select("id, display_name").in("id", ids);
    const nameBy = new Map((names ?? []).map((n: { id: string; display_name: string }) => [n.id, n.display_name]));
    setOpenShifts(
      rows.map((r: { id: string; app_user_id: string; started_at: string }) => ({
        id: r.id,
        app_user_id: r.app_user_id,
        started_at: r.started_at,
        display_name: nameBy.get(r.app_user_id) ?? r.app_user_id,
      })),
    );
  }, [companyId]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    await loadUsers();
    await loadCurrencies();
    await loadOpenShifts();
    setLoading(false);
  }, [loadUsers, loadCurrencies, loadOpenShifts]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    setHandoverToId((prev) => {
      const next = { ...prev };
      for (const s of openShifts) {
        if (!next[s.id]) {
          const other = users.find((u) => u.id !== s.app_user_id);
          next[s.id] = other?.id ?? "";
        }
      }
      return next;
    });
  }, [openShifts, users]);

  useEffect(() => {
    const h = () => void loadOpenShifts();
    realtimeHub.addEventListener(REALTIME_EVENTS.shiftsRefresh, h);
    return () => realtimeHub.removeEventListener(REALTIME_EVENTS.shiftsRefresh, h);
  }, [loadOpenShifts]);

  async function upsertWalletBalance(uid: string, currencyCode: string, amount: number) {
    if (!supabase) return;
    const { data: row, error: qerr } = await supabase
      .from("wallet_balance")
      .select("id")
      .eq("app_user_id", uid)
      .eq("currency_code", currencyCode)
      .maybeSingle();
    if (qerr) throw new Error(qerr.message);
    if (!row) {
      const { error: ierr } = await supabase.from("wallet_balance").insert({
        app_user_id: uid,
        currency_code: currencyCode,
        amount,
      });
      if (ierr) throw new Error(ierr.message);
      return;
    }
    const { error: uerr } = await supabase
      .from("wallet_balance")
      .update({ amount, updated_at: new Date().toISOString() })
      .eq("id", row.id);
    if (uerr) throw new Error(uerr.message);
  }

  async function onOpenShift(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOkMsg(null);
    if (!canEdit || !supabase || !companyId || !session?.user.id || !userId) {
      setError("Select a company user and ensure you have edit access.");
      return;
    }

    const { data: existing } = await supabase
      .from("cashier_shift")
      .select("id")
      .eq("app_user_id", userId)
      .is("ended_at", null)
      .maybeSingle();
    if (existing) {
      setError("This user already has an open shift. Close it before opening a new one.");
      return;
    }

    setBusy(true);
    try {
      const { data: shift, error: ierr } = await supabase
        .from("cashier_shift")
        .insert({
          company_id: companyId,
          app_user_id: userId,
          opened_by_app_user_id: session.user.id,
        })
        .select("id")
        .single();
      if (ierr || !shift) throw new Error(ierr?.message ?? "Could not create shift.");

      const balanceRows: Array<{ cashier_shift_id: string; currency_code: string; opening_amount: number }> = [];
      for (const ccy of currencies) {
        const raw = openingDraft[ccy] ?? "0";
        const v = Number(raw);
        if (!Number.isFinite(v) || v < 0) {
          throw new Error(`Invalid amount for ${ccy}.`);
        }
        balanceRows.push({
          cashier_shift_id: shift.id,
          currency_code: ccy,
          opening_amount: v,
        });
        await upsertWalletBalance(userId, ccy, v);
      }

      if (balanceRows.length > 0) {
        const { error: berr } = await supabase.from("cashier_shift_balance").insert(balanceRows);
        if (berr) throw new Error(berr.message);
      }

      setOkMsg("Shift opened. Cashier wallet matches opening amounts.");
      emitRealtime(REALTIME_EVENTS.walletsRefresh);
      emitRealtime(REALTIME_EVENTS.shiftsRefresh);
      void loadOpenShifts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Open shift failed.");
    } finally {
      setBusy(false);
    }
  }

  async function onCloseShift(shiftId: string, fromUserId: string) {
    setError(null);
    setOkMsg(null);
    if (!canEdit || !supabase || !companyId || !session?.user.id) return;
    const toUserId = handoverToId[shiftId]?.trim();
    if (!toUserId) {
      setError("Choose who receives the drawer (handover).");
      return;
    }
    if (toUserId === fromUserId) {
      setError("Handover must be to another user.");
      return;
    }

    setBusy(true);
    try {
      const { data: recvOpen, error: recvErr } = await supabase
        .from("cashier_shift")
        .select("id")
        .eq("app_user_id", toUserId)
        .is("ended_at", null)
        .maybeSingle();
      if (recvErr) throw new Error(recvErr.message);
      if (recvOpen?.id) {
        throw new Error("Receiving user already has an open shift. Close or finish that shift first.");
      }

      const { data: wallets, error: werr } = await supabase
        .from("wallet_balance")
        .select("currency_code, amount")
        .eq("app_user_id", fromUserId);
      if (werr) throw new Error(werr.message);

      const { data: existingRows, error: eerr } = await supabase
        .from("cashier_shift_balance")
        .select("id, currency_code, opening_amount")
        .eq("cashier_shift_id", shiftId);
      if (eerr) throw new Error(eerr.message);

      type ShiftBalRow = { id: string; currency_code: string; opening_amount: number };
      const existingTyped = (existingRows ?? []) as ShiftBalRow[];
      const byCcy = new Map(existingTyped.map((r) => [r.currency_code, r]));

      const walletList = (wallets ?? []) as Array<{ currency_code: string; amount: string | number }>;
      if (walletList.length === 0) {
        for (const ex of existingTyped) {
          const { error: zerr } = await supabase
            .from("cashier_shift_balance")
            .update({ closing_amount: 0 })
            .eq("id", ex.id);
          if (zerr) throw new Error(zerr.message);
        }
      }

      for (const w of walletList) {
        const ccy = w.currency_code;
        const closing = Number(w.amount);
        const ex = byCcy.get(ccy);
        if (ex) {
          const { error: uerr } = await supabase
            .from("cashier_shift_balance")
            .update({ closing_amount: closing })
            .eq("id", ex.id);
          if (uerr) throw new Error(uerr.message);
        } else {
          const { error: ierr } = await supabase.from("cashier_shift_balance").insert({
            cashier_shift_id: shiftId,
            currency_code: ccy,
            opening_amount: 0,
            closing_amount: closing,
          });
          if (ierr) throw new Error(ierr.message);
        }
      }

      for (const w of walletList) {
        const amt = Number(w.amount);
        await upsertWalletBalance(toUserId, w.currency_code, amt);
      }

      for (const w of walletList) {
        await upsertWalletBalance(fromUserId, w.currency_code, 0);
      }

      const endedAt = new Date().toISOString();
      const { error: cerr } = await supabase
        .from("cashier_shift")
        .update({
          ended_at: endedAt,
          handed_over_to_app_user_id: toUserId,
        })
        .eq("id", shiftId);
      if (cerr) throw new Error(cerr.message);

      const { data: newShift, error: nsErr } = await supabase
        .from("cashier_shift")
        .insert({
          company_id: companyId,
          app_user_id: toUserId,
          opened_by_app_user_id: session.user.id,
        })
        .select("id")
        .single();
      if (nsErr || !newShift) throw new Error(nsErr?.message ?? "Could not open shift for receiving user.");

      const { data: bWallets, error: bwErr } = await supabase
        .from("wallet_balance")
        .select("currency_code, amount")
        .eq("app_user_id", toUserId);
      if (bwErr) throw new Error(bwErr.message);

      const codeSet = new Set([...currencies, ...(bWallets ?? []).map((x: { currency_code: string }) => x.currency_code)]);
      const bMap = new Map(
        (bWallets ?? []).map((x: { currency_code: string; amount: string | number }) => [
          x.currency_code,
          Number(x.amount),
        ]),
      );
      const openRows: Array<{ cashier_shift_id: string; currency_code: string; opening_amount: number }> = [];
      for (const ccy of codeSet) {
        openRows.push({
          cashier_shift_id: newShift.id,
          currency_code: ccy,
          opening_amount: bMap.get(ccy) ?? 0,
        });
      }
      if (openRows.length > 0) {
        const { error: oerr } = await supabase.from("cashier_shift_balance").insert(openRows);
        if (oerr) throw new Error(oerr.message);
      }

      setOkMsg("Shift ended, drawer handed over, and the next cashier’s shift is open.");
      emitRealtime(REALTIME_EVENTS.shiftsRefresh);
      emitRealtime(REALTIME_EVENTS.walletsRefresh);
      void loadOpenShifts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Close shift failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!companyId) {
    return (
      <section className="mgmt-tab shifts-tab">
        <h3 className="mgmt-tab__title">Cashier shifts</h3>
        <p className="mgmt-tab__text">Assign a company to your user to manage shifts.</p>
      </section>
    );
  }

  return (
    <section className="mgmt-tab shifts-tab">
      <h3 className="mgmt-tab__title">Cashier shifts</h3>
      <p className="mgmt-tab__text">
        Manager opens a shift with <strong>opening</strong> cash per currency. When a shift <strong>ends</strong>, choose
        who receives the drawer: balances move to that user and their new shift opens automatically so they can work
        immediately.
      </p>

      {loading && <p className="shifts-tab__muted">Loading…</p>}
      {error && <p className="shifts-tab__error">{error}</p>}
      {okMsg && <p className="shifts-tab__ok">{okMsg}</p>}

      <form className="shifts-tab__form" onSubmit={(e) => void onOpenShift(e)}>
        <h4 className="shifts-tab__form-title">Open shift</h4>
        <div className="shifts-tab__row">
          <label>
            Cashier
            <select
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              disabled={!canEdit || busy || users.length === 0}
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.display_name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {currencies.length === 0 ? (
          <p className="shifts-tab__muted">Add currencies under Currencies first.</p>
        ) : (
          <div className="shifts-tab__grid">
            {currencies.map((ccy) => (
              <label key={ccy}>
                Opening {ccy}
                <input
                  type="text"
                  inputMode="decimal"
                  value={openingDraft[ccy] ?? "0"}
                  onChange={(e) => setOpeningDraft((d) => ({ ...d, [ccy]: e.target.value }))}
                  disabled={!canEdit || busy}
                />
              </label>
            ))}
          </div>
        )}
        <button
          type="submit"
          className="app-button app-button--primary"
          disabled={!canEdit || busy || !userId || currencies.length === 0}
        >
          Open shift
        </button>
        {!canEdit && <p className="shifts-tab__ro">View-only: Manager or Admin CanEdit required.</p>}
      </form>

      <div className="shifts-tab__open-list">
        <h4 className="shifts-tab__form-title">Open shifts</h4>
        {openShifts.length === 0 ? (
          <p className="shifts-tab__muted">No open shifts.</p>
        ) : (
          <ul className="shifts-tab__ul">
            {openShifts.map((s) => {
              const others = users.filter((u) => u.id !== s.app_user_id);
              const canHand = others.length > 0;
              return (
                <li key={s.id} className="shifts-tab__li shifts-tab__li--handover">
                  <div className="shifts-tab__li-main">
                    <strong>{s.display_name}</strong>
                    <span className="shifts-tab__muted"> · started {new Date(s.started_at).toLocaleString()}</span>
                  </div>
                  <label className="shifts-tab__handover-label">
                    Hand drawer to
                    <select
                      value={handoverToId[s.id] ?? ""}
                      onChange={(e) => setHandoverToId((m) => ({ ...m, [s.id]: e.target.value }))}
                      disabled={!canEdit || busy || !canHand}
                    >
                      <option value="">—</option>
                      {others.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.display_name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="app-button app-button--primary"
                    disabled={!canEdit || busy || !canHand}
                    onClick={() => void onCloseShift(s.id, s.app_user_id)}
                  >
                    End shift &amp; hand over
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
