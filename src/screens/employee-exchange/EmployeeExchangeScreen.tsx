import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { RESOURCE } from "../../lib/permissions";
import { supabase } from "../../lib/supabase";
import { emitRealtime, REALTIME_EVENTS, realtimeHub } from "../../realtime/realtimeHub";
import "./EmployeeExchangeScreen.css";

type RateRow = {
  id: string;
  company_id: string;
  currency_code: string;
  numeric_code: number;
  usd_reference_bundle: number;
  buy_usd: number;
  sell_usd: number;
};

type Line = {
  id: string;
  currency_code: string;
  numeric_code: string;
  amount: string;
};

const USD_TOLERANCE = 0.01;

function makeLine(currencyCode = ""): Line {
  return { id: crypto.randomUUID(), currency_code: currencyCode, numeric_code: "", amount: "" };
}

export function EmployeeExchangeScreen() {
  const { canView, canEdit, forcedExchange, session } = useAuth();
  const viewOk = forcedExchange || canView(RESOURCE.exchange);
  const editOk = canEdit(RESOURCE.exchange);

  const readOnly = !editOk;
  const companyId = session?.user.company_id ?? null;
  const [memo, setMemo] = useState("");
  const [rates, setRates] = useState<RateRow[]>([]);
  /** One placeholder row renders immediately; default currency fills in when rates load (avoids empty-table flash). */
  const [sellRows, setSellRows] = useState<Line[]>(() => [makeLine()]);
  const [buyRows, setBuyRows] = useState<Line[]>(() => [makeLine()]);
  const [sellInput, setSellInput] = useState<Line>(makeLine());
  const [buyInput, setBuyInput] = useState<Line>(makeLine());
  const [editingSellId, setEditingSellId] = useState<string | null>(null);
  const [editingBuyId, setEditingBuyId] = useState<string | null>(null);
  const [loadingRates, setLoadingRates] = useState(true);
  const [loadingBalances, setLoadingBalances] = useState(true);
  /** Manager must open a cashier shift before wallet amounts are shown and exchanges run. */
  const [shiftOpen, setShiftOpen] = useState(false);
  const [walletByCurrency, setWalletByCurrency] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const firstSellCodeRef = useRef<HTMLInputElement | null>(null);
  const sellAmountInputRef = useRef<HTMLInputElement | null>(null);
  const buyCodeInputRef = useRef<HTMLInputElement | null>(null);
  const buyAmountInputRef = useRef<HTMLInputElement | null>(null);
  const [activePanel, setActivePanel] = useState<"sell" | "buy">("sell");

  const ratesByCode = useMemo(() => new Map(rates.map((r) => [r.currency_code, r])), [rates]);
  const ratesByNumericCode = useMemo(
    () => new Map(rates.map((r) => [String(r.numeric_code), r])),
    [rates],
  );

  const currencyOptions = useMemo(
    () =>
      rates
        .slice()
        .sort((a, b) => a.numeric_code - b.numeric_code)
        .map((r) => ({ currency: r.currency_code, numericCode: r.numeric_code })),
    [rates],
  );
  const numericCodeOptions = useMemo(() => currencyOptions.map((c) => String(c.numericCode)), [currencyOptions]);

  const defaultCurrency = currencyOptions[0]?.currency ?? "";

  function getUsdPerUnit(rate: RateRow, side: "buy" | "sell"): number {
    const bundle = Number(rate.usd_reference_bundle);
    const q = Number(side === "sell" ? rate.sell_usd : rate.buy_usd);
    if (!Number.isFinite(bundle) || bundle <= 0 || !Number.isFinite(q) || q <= 0) return 0;

    // Backward-compatible dual meaning without DB changes:
    // - If q is large (e.g. IQD 150000), treat it as "local per 1 USD-bundle" and bundle as USD-bundle.
    //   Then USD per local unit = 1 / (localPerUsd) = bundle / q
    // - If q is small (e.g. 115) and bundle is 100, treat it as "USD for local bundle".
    //   Then USD per local unit = q / bundle
    const looksLikeLocalPerUsd = q >= 1000;
    return looksLikeLocalPerUsd ? bundle / q : q / bundle;
  }

  function getDisplayRateForTransaction(rate: RateRow, side: "buy" | "sell"): number | null {
    const bundle = Number(rate.usd_reference_bundle);
    const q = Number(side === "sell" ? rate.sell_usd : rate.buy_usd);
    if (!Number.isFinite(bundle) || bundle <= 0 || !Number.isFinite(q) || q <= 0) return null;
    // Keep something meaningful for the Transactions list:
    // - IQD-style: large q => "local per USD" (q / bundle, bundle is USD-bundle)
    // - bundle-style: small q => "USD per 1 unit" (q / bundle, bundle is local-bundle)
    return q / bundle;
  }

  const toUsdSell = useCallback(
    (currencyCode: string, amountRaw: string): number => {
      const rate = ratesByCode.get(currencyCode);
      const amt = Number(amountRaw);
      if (!rate || !Number.isFinite(amt) || amt <= 0 || rate.usd_reference_bundle <= 0) return 0;
      const usdPerUnit = getUsdPerUnit(rate, "sell");
      if (usdPerUnit <= 0) return 0;
      return amt * usdPerUnit;
    },
    [ratesByCode],
  );

  const toUsdBuy = useCallback(
    (currencyCode: string, amountRaw: string): number => {
      const rate = ratesByCode.get(currencyCode);
      const amt = Number(amountRaw);
      if (!rate || !Number.isFinite(amt) || amt <= 0 || rate.usd_reference_bundle <= 0) return 0;
      const usdPerUnit = getUsdPerUnit(rate, "buy");
      if (usdPerUnit <= 0) return 0;
      return amt * usdPerUnit;
    },
    [ratesByCode],
  );

  const sellTotalUsd = useMemo(
    () => sellRows.reduce((sum, r) => sum + toUsdSell(r.currency_code, r.amount), 0),
    [sellRows, toUsdSell],
  );
  const buyTotalUsd = useMemo(
    () => buyRows.reduce((sum, r) => sum + toUsdBuy(r.currency_code, r.amount), 0),
    [buyRows, toUsdBuy],
  );

  const hasSell = useMemo(() => sellRows.some((r) => Number(r.amount) > 0), [sellRows]);
  const hasBuy = useMemo(() => buyRows.some((r) => Number(r.amount) > 0), [buyRows]);
  const hasValidCurrencies = useMemo(
    () =>
      [...sellRows, ...buyRows]
        .filter((r) => Number(r.amount) > 0)
        .every((r) => ratesByCode.has(r.currency_code)),
    [sellRows, buyRows, ratesByCode],
  );
  const balanced = Math.abs(sellTotalUsd - buyTotalUsd) <= USD_TOLERANCE;
  const canExecute =
    viewOk && editOk && shiftOpen && hasSell && hasBuy && hasValidCurrencies && balanced && !busy;

  const balanceRows = useMemo(() => {
    const ordered = rates.map((r) => r.currency_code);
    const seen = new Set(ordered);
    const extra = Object.keys(walletByCurrency)
      .filter((c) => !seen.has(c))
      .sort((a, b) => a.localeCompare(b));
    return [...ordered, ...extra].map((code) => ({
      currency_code: code,
      amount: walletByCurrency[code] ?? 0,
    }));
  }, [rates, walletByCurrency]);

  function formatRateCell(n: number | null): string {
    if (n == null || !Number.isFinite(n)) return "—";
    return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
  }

  useEffect(() => {
    if (!defaultCurrency) return;
    const baseCode = String(ratesByCode.get(defaultCurrency)?.numeric_code ?? "");
    setSellInput((prev) =>
      prev.currency_code ? prev : { ...prev, currency_code: defaultCurrency, numeric_code: baseCode },
    );
    setBuyInput((prev) =>
      prev.currency_code ? prev : { ...prev, currency_code: defaultCurrency, numeric_code: baseCode },
    );
    setSellRows((prev) => {
      if (prev.length === 0) {
        return [{ ...makeLine(defaultCurrency), numeric_code: baseCode, amount: "" }];
      }
      const [first, ...rest] = prev;
      if (!first.currency_code) {
        return [{ ...first, currency_code: defaultCurrency, numeric_code: baseCode }, ...rest];
      }
      return prev;
    });
    setBuyRows((prev) => {
      if (prev.length === 0) {
        return [{ ...makeLine(defaultCurrency), numeric_code: baseCode, amount: "" }];
      }
      const [first, ...rest] = prev;
      if (!first.currency_code) {
        return [{ ...first, currency_code: defaultCurrency, numeric_code: baseCode }, ...rest];
      }
      return prev;
    });
  }, [defaultCurrency, ratesByCode]);

  useEffect(() => {
    if (editingSellId || sellRows.length === 0) return;
    const first = sellRows[0];
    setEditingSellId(first.id);
    setSellInput({ ...first });
  }, [sellRows, editingSellId]);

  useEffect(() => {
    if (editingBuyId || buyRows.length === 0) return;
    const first = buyRows[0];
    setEditingBuyId(first.id);
    setBuyInput({ ...first });
  }, [buyRows, editingBuyId]);

  useEffect(() => {
    firstSellCodeRef.current?.focus();
  }, [rates.length]);

  useEffect(() => {
    setActivePanel("sell");
    setTimeout(() => {
      firstSellCodeRef.current?.focus();
      firstSellCodeRef.current?.select();
    }, 0);
  }, []);

  const loadRates = useCallback(async () => {
    if (!supabase || !companyId) {
      setRates([]);
      setLoadingRates(false);
      return;
    }
    setLoadingRates(true);
    const { data, error: qerr } = await supabase
      .from("exchange_rate")
      .select("id, company_id, currency_code, numeric_code, usd_reference_bundle, buy_usd, sell_usd")
      .eq("company_id", companyId)
      .order("numeric_code");
    setLoadingRates(false);
    if (qerr) {
      setError(qerr.message);
      return;
    }
    setRates((data ?? []) as RateRow[]);
  }, [companyId]);

  const refreshShiftAndBalances = useCallback(async () => {
    if (!supabase || !session?.user.id) {
      setShiftOpen(false);
      setWalletByCurrency({});
      setLoadingBalances(false);
      return;
    }
    setLoadingBalances(true);
    const { data: shiftRow, error: sErr } = await supabase
      .from("cashier_shift")
      .select("id")
      .eq("app_user_id", session.user.id)
      .is("ended_at", null)
      .maybeSingle();
    if (sErr) {
      console.error(sErr);
      setShiftOpen(false);
      setWalletByCurrency({});
      setLoadingBalances(false);
      return;
    }
    const open = !!shiftRow?.id;
    setShiftOpen(open);
    if (!open) {
      setWalletByCurrency({});
      setLoadingBalances(false);
      return;
    }
    const { data, error: qerr } = await supabase
      .from("wallet_balance")
      .select("currency_code, amount")
      .eq("app_user_id", session.user.id);
    setLoadingBalances(false);
    if (qerr) {
      console.error(qerr);
      setWalletByCurrency({});
      return;
    }
    const next: Record<string, number> = {};
    for (const row of data ?? []) {
      const r = row as { currency_code: string; amount: string | number };
      next[r.currency_code] = Number(r.amount);
    }
    setWalletByCurrency(next);
  }, [session?.user.id]);

  useEffect(() => {
    void loadRates();
  }, [loadRates]);

  useEffect(() => {
    void refreshShiftAndBalances();
  }, [refreshShiftAndBalances]);

  useEffect(() => {
    const handler = () => void refreshShiftAndBalances();
    realtimeHub.addEventListener(REALTIME_EVENTS.walletsRefresh, handler);
    realtimeHub.addEventListener(REALTIME_EVENTS.shiftsRefresh, handler);
    return () => {
      realtimeHub.removeEventListener(REALTIME_EVENTS.walletsRefresh, handler);
      realtimeHub.removeEventListener(REALTIME_EVENTS.shiftsRefresh, handler);
    };
  }, [refreshShiftAndBalances]);

  function resetLineDraft(): Line {
    const ncode = String(ratesByCode.get(defaultCurrency)?.numeric_code ?? "");
    return { ...makeLine(defaultCurrency), numeric_code: ncode };
  }

  function onSellNumericCodeChange(raw: string) {
    const typed = raw.replace(/\D/g, "");
    if (typed && !numericCodeOptions.some((code) => code.startsWith(typed))) return;
    const rate = ratesByNumericCode.get(typed);
    setSellInput((prev) => ({
      ...prev,
      numeric_code: typed,
      currency_code: rate?.currency_code ?? "",
    }));
  }

  function onBuyNumericCodeChange(raw: string) {
    const typed = raw.replace(/\D/g, "");
    if (typed && !numericCodeOptions.some((code) => code.startsWith(typed))) return;
    const rate = ratesByNumericCode.get(typed);
    setBuyInput((prev) => ({
      ...prev,
      numeric_code: typed,
      currency_code: rate?.currency_code ?? "",
    }));
  }

  function deriveRemainderAmount(side: "sell" | "buy", draft: Line): string {
    if (Number(draft.amount) > 0) return draft.amount;
    const rate = ratesByCode.get(draft.currency_code);
    if (!rate || rate.usd_reference_bundle <= 0) return "";
    const usdPerUnit = getUsdPerUnit(rate, side);
    if (!Number.isFinite(usdPerUnit) || usdPerUnit <= 0) return "";
    const baseSideTotal = side === "sell" ? sellTotalUsd : buyTotalUsd;
    const oppositeTotal = side === "sell" ? buyTotalUsd : sellTotalUsd;
    const editingId = side === "sell" ? editingSellId : editingBuyId;
    const editingRows = side === "sell" ? sellRows : buyRows;
    const existingUsd = editingId
      ? (side === "sell"
          ? toUsdSell(draft.currency_code, editingRows.find((r) => r.id === editingId)?.amount ?? "")
          : toUsdBuy(draft.currency_code, editingRows.find((r) => r.id === editingId)?.amount ?? ""))
      : 0;
    const thisSideWithoutEdit = Math.max(baseSideTotal - existingUsd, 0);
    const remainingUsd = Math.max(oppositeTotal - thisSideWithoutEdit, 0);
    if (remainingUsd <= 0) return "";
    return (remainingUsd / usdPerUnit).toFixed(4);
  }

  function commitSellInput() {
    if (readOnly) return false;
    if (!ratesByNumericCode.has(sellInput.numeric_code) || !sellInput.currency_code) {
      setError("Sell code must be one of the configured numeric codes.");
      firstSellCodeRef.current?.focus();
      firstSellCodeRef.current?.select();
      return false;
    }
    const resolved = deriveRemainderAmount("sell", sellInput);
    if (Number(resolved) <= 0) {
      setError("Sell amount is required.");
      sellAmountInputRef.current?.focus();
      sellAmountInputRef.current?.select();
      return false;
    }
    setError(null);
    if (editingSellId) {
      const nextLine = { ...sellInput, amount: resolved };
      setSellRows((prev) => prev.map((r) => (r.id === editingSellId ? nextLine : r)));
      setSellInput(nextLine);
    } else {
      setSellRows((prev) => [...prev, { ...sellInput, amount: resolved }]);
      setSellInput(resetLineDraft());
    }
    return true;
  }

  function commitBuyInput() {
    if (readOnly) return false;
    if (!ratesByNumericCode.has(buyInput.numeric_code) || !buyInput.currency_code) {
      setError("Buy code must be one of the configured numeric codes.");
      buyCodeInputRef.current?.focus();
      buyCodeInputRef.current?.select();
      return false;
    }
    const resolved = deriveRemainderAmount("buy", buyInput);
    if (Number(resolved) <= 0) {
      setError("Buy amount is required.");
      buyAmountInputRef.current?.focus();
      buyAmountInputRef.current?.select();
      return false;
    }
    setError(null);
    if (editingBuyId) {
      const nextLine = { ...buyInput, amount: resolved };
      setBuyRows((prev) => prev.map((r) => (r.id === editingBuyId ? nextLine : r)));
      setBuyInput(nextLine);
    } else {
      setBuyRows((prev) => [...prev, { ...buyInput, amount: resolved }]);
      setBuyInput(resetLineDraft());
    }
    return true;
  }

  function createNewSellRow() {
    if (readOnly || !defaultCurrency) return;
    const row = resetLineDraft();
    setSellRows((prev) => [...prev, row]);
    setEditingSellId(row.id);
    setSellInput({ ...row });
    setTimeout(() => {
      firstSellCodeRef.current?.focus();
      firstSellCodeRef.current?.select();
    }, 0);
  }

  function createNewBuyRow() {
    if (readOnly || !defaultCurrency) return;
    const row = resetLineDraft();
    setBuyRows((prev) => [...prev, row]);
    setEditingBuyId(row.id);
    setBuyInput({ ...row });
    setTimeout(() => {
      buyCodeInputRef.current?.focus();
      buyCodeInputRef.current?.select();
    }, 0);
  }

  function onSellRowClick(row: Line) {
    if (readOnly) return;
    setEditingSellId(row.id);
    setSellInput({ ...row });
    setActivePanel("sell");
    setTimeout(() => firstSellCodeRef.current?.focus(), 0);
  }

  function onBuyRowClick(row: Line) {
    if (readOnly) return;
    setEditingBuyId(row.id);
    setBuyInput({ ...row });
    setActivePanel("buy");
    setTimeout(() => buyCodeInputRef.current?.focus(), 0);
  }

  function deleteSellRow(id: string) {
    if (readOnly) return;
    setSellRows((prev) => prev.filter((r) => r.id !== id));
    if (editingSellId === id) {
      const next = sellRows.find((r) => r.id !== id);
      if (next) {
        setEditingSellId(next.id);
        setSellInput({ ...next });
      } else {
        setEditingSellId(null);
        setSellInput(resetLineDraft());
      }
    }
  }

  function deleteBuyRow(id: string) {
    if (readOnly) return;
    setBuyRows((prev) => prev.filter((r) => r.id !== id));
    if (editingBuyId === id) {
      const next = buyRows.find((r) => r.id !== id);
      if (next) {
        setEditingBuyId(next.id);
        setBuyInput({ ...next });
      } else {
        setEditingBuyId(null);
        setBuyInput(resetLineDraft());
      }
    }
  }

  function onSellCodeEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!ratesByNumericCode.has(sellInput.numeric_code)) {
      setError("Sell code must be one of the configured numeric codes.");
      firstSellCodeRef.current?.focus();
      firstSellCodeRef.current?.select();
      return;
    }
    setError(null);
    sellAmountInputRef.current?.focus();
    sellAmountInputRef.current?.select();
  }

  function onSellAmountEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!commitSellInput()) return;
    setTimeout(() => {
      buyCodeInputRef.current?.focus();
      buyCodeInputRef.current?.select();
    }, 0);
  }

  function onBuyCodeEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!ratesByNumericCode.has(buyInput.numeric_code)) {
      setError("Buy code must be one of the configured numeric codes.");
      buyCodeInputRef.current?.focus();
      buyCodeInputRef.current?.select();
      return;
    }
    setError(null);
    buyAmountInputRef.current?.focus();
    buyAmountInputRef.current?.select();
  }

  function onBuyAmountEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!commitBuyInput()) return;
    setTimeout(() => {
      firstSellCodeRef.current?.focus();
      firstSellCodeRef.current?.select();
    }, 0);
  }

  function onScreenDigitKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (readOnly) return;
    if (!/^\d$/.test(e.key)) return;
    const target = e.target as HTMLElement | null;
    const isTextEntry =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      target?.isContentEditable;
    if (isTextEntry) return;

    e.preventDefault();
    if (activePanel === "buy") {
      onBuyNumericCodeChange((buyInput.numeric_code ?? "") + e.key);
      setTimeout(() => {
        buyCodeInputRef.current?.focus();
        buyCodeInputRef.current?.setSelectionRange(1, 1);
      }, 0);
      return;
    }
    onSellNumericCodeChange((sellInput.numeric_code ?? "") + e.key);
    setTimeout(() => {
      firstSellCodeRef.current?.focus();
      firstSellCodeRef.current?.setSelectionRange(1, 1);
    }, 0);
  }

  async function adjustWallet(appUserId: string, currencyCode: string, delta: number) {
    if (!supabase || delta === 0) return;
    const { data: row, error: qerr } = await supabase
      .from("wallet_balance")
      .select("id, amount")
      .eq("app_user_id", appUserId)
      .eq("currency_code", currencyCode)
      .maybeSingle();
    if (qerr) throw new Error(qerr.message);
    if (!row) {
      const { error: ierr } = await supabase.from("wallet_balance").insert({
        app_user_id: appUserId,
        currency_code: currencyCode,
        amount: delta,
      });
      if (ierr) throw new Error(ierr.message);
      return;
    }
    const next = Number(row.amount) + delta;
    const { error: uerr } = await supabase
      .from("wallet_balance")
      .update({ amount: next, updated_at: new Date().toISOString() })
      .eq("id", row.id);
    if (uerr) throw new Error(uerr.message);
  }

  async function handleCommit() {
    if (!canExecute || !supabase || !session?.user.id) return;
    setBusy(true);
    setError(null);
    setOkMsg(null);

    try {
      const sellValid = sellRows.filter((r) => Number(r.amount) > 0);
      const buyValid = buyRows.filter((r) => Number(r.amount) > 0);
      const unresolved = [...sellValid, ...buyValid].find((r) => !ratesByCode.has(r.currency_code));
      if (unresolved) {
        throw new Error("One or more numeric codes do not map to a configured currency.");
      }

      const { data: ticket, error: terr } = await supabase
        .from("exchange_ticket")
        .insert({
          app_user_id: session.user.id,
          company_id: companyId,
          memo: memo || null,
          sell_total_usd: sellTotalUsd,
          buy_total_usd: buyTotalUsd,
          balanced: true,
        })
        .select("id")
        .single();
      if (terr || !ticket) throw new Error(terr?.message ?? "Could not create exchange ticket.");

      const currenciesInvolved = [...new Set([...sellValid, ...buyValid].map((r) => r.currency_code))];
      const { data: wbSnap, error: wbErr } = await supabase
        .from("wallet_balance")
        .select("currency_code, amount")
        .eq("app_user_id", session.user.id)
        .in("currency_code", currenciesInvolved);
      if (wbErr) throw new Error(wbErr.message);
      const running = new Map<string, number>();
      for (const c of currenciesInvolved) {
        running.set(c, Number(wbSnap?.find((w) => w.currency_code === c)?.amount ?? 0));
      }

      const lineRows: Array<{
        exchange_ticket_id: string;
        side: "sell" | "buy";
        line_no: number;
        numeric_code: number;
        currency_code: string;
        amount: number;
        usd_value: number;
        usd_per_unit: number;
        wallet_balance_before: number;
        wallet_balance_after: number;
      }> = [];

      for (let idx = 0; idx < sellValid.length; idx++) {
        const r = sellValid[idx];
        const rate = ratesByCode.get(r.currency_code)!;
        const usdPerUnit = getUsdPerUnit(rate, "sell");
        const amt = Number(r.amount);
        const ccy = r.currency_code;
        const before = running.get(ccy) ?? 0;
        const after = before - amt;
        running.set(ccy, after);
        lineRows.push({
          exchange_ticket_id: ticket.id,
          side: "sell",
          line_no: idx + 1,
          numeric_code: rate.numeric_code,
          currency_code: r.currency_code,
          amount: amt,
          usd_value: toUsdSell(r.currency_code, r.amount),
          usd_per_unit: usdPerUnit,
          wallet_balance_before: before,
          wallet_balance_after: after,
        });
      }
      for (let idx = 0; idx < buyValid.length; idx++) {
        const r = buyValid[idx];
        const rate = ratesByCode.get(r.currency_code)!;
        const usdPerUnit = getUsdPerUnit(rate, "buy");
        const amt = Number(r.amount);
        const ccy = r.currency_code;
        const before = running.get(ccy) ?? 0;
        const after = before + amt;
        running.set(ccy, after);
        lineRows.push({
          exchange_ticket_id: ticket.id,
          side: "buy",
          line_no: idx + 1,
          numeric_code: rate.numeric_code,
          currency_code: r.currency_code,
          amount: amt,
          usd_value: toUsdBuy(r.currency_code, r.amount),
          usd_per_unit: usdPerUnit,
          wallet_balance_before: before,
          wallet_balance_after: after,
        });
      }

      const { error: lerr } = await supabase.from("exchange_ticket_line").insert(lineRows);
      if (lerr) throw new Error(lerr.message);

      // One invoice row in `transactions` + multiple `transaction_line` rows (grouped UI like POS).
      const s0 = sellValid[0];
      const b0 = buyValid[0];
      const sRate0 = ratesByCode.get(s0.currency_code);
      const bRate0 = ratesByCode.get(b0.currency_code);
      const txNote = [memo?.trim(), `Ticket ${ticket.id.slice(0, 8)}`].filter(Boolean).join(" · ") || null;

      const { data: shiftActive, error: shiftErr } = await supabase
        .from("cashier_shift")
        .select("id")
        .eq("app_user_id", session.user.id)
        .is("ended_at", null)
        .maybeSingle();
      if (shiftErr) throw new Error(shiftErr.message);
      if (!shiftActive?.id) throw new Error("No open shift — cannot record a transaction.");

      const { data: txRow, error: txErr } = await supabase
        .from("transactions")
        .insert({
          company_id: companyId,
          exchange_ticket_id: ticket.id,
          cashier_shift_id: shiftActive.id,
          note: txNote,
          sell_amount: Number(s0.amount),
          buy_amount: Number(b0.amount),
          sell_currency: s0.currency_code,
          buy_currency: b0.currency_code,
          sell_rate: sRate0 ? getDisplayRateForTransaction(sRate0, "sell") : null,
          buy_rate: bRate0 ? getDisplayRateForTransaction(bRate0, "buy") : null,
        })
        .select("id")
        .single();
      if (txErr || !txRow) throw new Error(txErr?.message ?? "Could not create transaction.");

      const lineInserts: Array<{
        transaction_id: string;
        sort_order: number;
        side: "sell" | "buy";
        currency_code: string;
        amount: number;
        display_rate: number | null;
      }> = [];
      let ord = 1;
      for (const r of sellValid) {
        const rate = ratesByCode.get(r.currency_code)!;
        lineInserts.push({
          transaction_id: txRow.id,
          sort_order: ord++,
          side: "sell",
          currency_code: r.currency_code,
          amount: Number(r.amount),
          display_rate: getDisplayRateForTransaction(rate, "sell"),
        });
      }
      for (const r of buyValid) {
        const rate = ratesByCode.get(r.currency_code)!;
        lineInserts.push({
          transaction_id: txRow.id,
          sort_order: ord++,
          side: "buy",
          currency_code: r.currency_code,
          amount: Number(r.amount),
          display_rate: getDisplayRateForTransaction(rate, "buy"),
        });
      }
      const { error: tlErr } = await supabase.from("transaction_line").insert(lineInserts);
      if (tlErr) throw new Error(tlErr.message);

      for (const r of sellValid) {
        await adjustWallet(session.user.id, r.currency_code, -Number(r.amount));
      }
      for (const r of buyValid) {
        await adjustWallet(session.user.id, r.currency_code, Number(r.amount));
      }

      setOkMsg(`Exchange saved. Ticket ${ticket.id.slice(0, 8)} created.`);
      setMemo("");
      setSellRows([makeLine()]);
      setBuyRows([makeLine()]);
      setEditingSellId(null);
      setEditingBuyId(null);
      setSellInput(resetLineDraft());
      setBuyInput(resetLineDraft());
      emitRealtime(REALTIME_EVENTS.exchangeCommitted);
      emitRealtime(REALTIME_EVENTS.walletsRefresh);
      emitRealtime(REALTIME_EVENTS.auditRefresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Exchange failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="employee-exchange" onKeyDownCapture={onScreenDigitKeyDown}>
      {!viewOk && (
        <p className="employee-exchange__warn">No exchange view permission — check role_permission.</p>
      )}
      {!companyId && <p className="employee-exchange__warn">Your user has no company assigned.</p>}
      {companyId && !loadingBalances && !shiftOpen && (
        <p className="employee-exchange__warn">
          No open shift for you — a manager must open your shift and set opening cash under{" "}
          <strong>Management → Shifts</strong> before balances appear and exchanges can run.
        </p>
      )}
      {loadingRates && <p className="employee-exchange__hint">Loading currencies...</p>}
      {!loadingRates && companyId && rates.length === 0 && (
        <p className="employee-exchange__warn">No currencies configured for your company in Management.</p>
      )}

      {companyId && rates.length > 0 && (
        <section className="employee-exchange__rates-tier" aria-label="Current buy and sell rates">
          <div className="employee-exchange__rates-tier-head">
            <span className="employee-exchange__tier-label">Rates</span>
            <span className="employee-exchange__tier-sublabel">
              Buy = desk sells to customer · Sell = customer sells to desk
            </span>
          </div>
          <div className="employee-exchange__rates-strip">
            {rates.map((r) => (
              <div className="employee-exchange__rate-item" key={r.id}>
                <div className="employee-exchange__rate-item-id">
                  {r.numeric_code} · {r.currency_code}
                </div>
                <div className="employee-exchange__rate-item-values">
                  <div className="employee-exchange__rate-item-line">
                    <span className="employee-exchange__rate-item-tag">Buy</span>
                    <span className="employee-exchange__rate-item-num">
                      {formatRateCell(getDisplayRateForTransaction(r, "buy"))}
                    </span>
                  </div>
                  <div className="employee-exchange__rate-item-line">
                    <span className="employee-exchange__rate-item-tag">Sell</span>
                    <span className="employee-exchange__rate-item-num">
                      {formatRateCell(getDisplayRateForTransaction(r, "sell"))}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="employee-exchange__exchange-tier">
        <div className="employee-exchange__toolbar">
          <div className="employee-exchange__toolbar-summary">
            <span className="employee-exchange__toolbar-label">USD</span>
            <span>Sell leg ≈ {sellTotalUsd.toFixed(2)}</span>
            <span>·</span>
            <span>Buy leg ≈ {buyTotalUsd.toFixed(2)}</span>
          </div>
          <label className="employee-exchange__toolbar-memo">
            Memo
            <input
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              disabled={readOnly}
              placeholder="Ticket notes"
            />
          </label>
          <div className="employee-exchange__toolbar-actions">
            <button
              type="button"
              className="app-button"
              disabled={busy}
              onClick={() => {
                void loadRates();
                void refreshShiftAndBalances();
              }}
            >
              Refresh rates · balances
            </button>
            <button
              type="button"
              className="app-button app-button--primary"
              disabled={!canExecute}
              onClick={handleCommit}
            >
              {busy ? "Executing..." : "Execute exchange"}
            </button>
          </div>
        </div>

        <div className="employee-exchange__grids">
        <section className="employee-exchange__panel employee-exchange__panel--sell">
          <h3 className="employee-exchange__panel-title">Sell panel</h3>
          <div className="employee-exchange__entry-line">
            <input
              ref={firstSellCodeRef}
              className="employee-exchange__line-code"
              value={sellInput.numeric_code}
              onChange={(e) => onSellNumericCodeChange(e.target.value)}
              onKeyDown={onSellCodeEnter}
              onFocus={() => setActivePanel("sell")}
              disabled={readOnly}
              placeholder="Code"
              inputMode="numeric"
            />
            <select
              className="employee-exchange__select"
              value={sellInput.currency_code}
              onFocus={() => setActivePanel("sell")}
              onChange={(e) =>
                setSellInput((prev) => ({
                  ...prev,
                  currency_code: e.target.value,
                  numeric_code: String(ratesByCode.get(e.target.value)?.numeric_code ?? ""),
                }))
              }
              disabled={readOnly}
            >
              {currencyOptions.map((c) => (
                <option key={c.currency} value={c.currency}>
                  {c.currency}
                </option>
              ))}
            </select>
            <input
              ref={sellAmountInputRef}
              className="employee-exchange__input"
              value={sellInput.amount}
              onChange={(e) => setSellInput((prev) => ({ ...prev, amount: e.target.value }))}
              onKeyDown={onSellAmountEnter}
              onFocus={() => setActivePanel("sell")}
              disabled={readOnly}
              placeholder="0.0000 (blank = auto)"
            />
            <button type="button" className="app-button app-button--primary" onClick={createNewSellRow} disabled={readOnly}>
              +
            </button>
            <span className="employee-exchange__line-total">USD {sellTotalUsd.toFixed(2)}</span>
          </div>
          <table className="employee-exchange__grid">
            <thead>
              <tr>
                <th>Code</th>
                <th>Currency</th>
                <th>Amount</th>
                <th>USD value</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {sellRows.map((row) => (
                <tr key={row.id} onClick={() => onSellRowClick(row)} className="employee-exchange__data-row">
                  <td>{row.numeric_code}</td>
                  <td>{row.currency_code}</td>
                  <td>{row.amount}</td>
                  <td>{toUsdSell(row.currency_code, row.amount).toFixed(2)}</td>
                  <td>
                    <button
                      type="button"
                      className="app-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteSellRow(row.id);
                      }}
                      disabled={readOnly}
                    >
                      Del
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <footer className="employee-exchange__footer">
            Uses sell leg: customer sells to desk.
          </footer>
        </section>

        <section className="employee-exchange__panel employee-exchange__panel--buy">
          <h3 className="employee-exchange__panel-title">Buy panel</h3>
          <div className="employee-exchange__entry-line">
            <input
              ref={buyCodeInputRef}
              className="employee-exchange__line-code"
              value={buyInput.numeric_code}
              onChange={(e) => onBuyNumericCodeChange(e.target.value)}
              onKeyDown={onBuyCodeEnter}
              onFocus={() => setActivePanel("buy")}
              disabled={readOnly}
              placeholder="Code"
              inputMode="numeric"
            />
            <select
              className="employee-exchange__select"
              value={buyInput.currency_code}
              onFocus={() => setActivePanel("buy")}
              onChange={(e) =>
                setBuyInput((prev) => ({
                  ...prev,
                  currency_code: e.target.value,
                  numeric_code: String(ratesByCode.get(e.target.value)?.numeric_code ?? ""),
                }))
              }
              disabled={readOnly}
            >
              {currencyOptions.map((c) => (
                <option key={c.currency} value={c.currency}>
                  {c.currency}
                </option>
              ))}
            </select>
            <input
              ref={buyAmountInputRef}
              className="employee-exchange__input"
              value={buyInput.amount}
              onChange={(e) => setBuyInput((prev) => ({ ...prev, amount: e.target.value }))}
              onKeyDown={onBuyAmountEnter}
              onFocus={() => setActivePanel("buy")}
              disabled={readOnly}
              placeholder="0.0000 (blank = auto)"
            />
            <button type="button" className="app-button app-button--primary" onClick={createNewBuyRow} disabled={readOnly}>
              +
            </button>
            <span className="employee-exchange__line-total">USD {buyTotalUsd.toFixed(2)}</span>
          </div>
          <table className="employee-exchange__grid">
            <thead>
              <tr>
                <th>Code</th>
                <th>Currency</th>
                <th>Amount</th>
                <th>USD value</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {buyRows.map((row) => (
                <tr key={row.id} onClick={() => onBuyRowClick(row)} className="employee-exchange__data-row">
                  <td>{row.numeric_code}</td>
                  <td>{row.currency_code}</td>
                  <td>{row.amount}</td>
                  <td>{toUsdBuy(row.currency_code, row.amount).toFixed(2)}</td>
                  <td>
                    <button
                      type="button"
                      className="app-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteBuyRow(row.id);
                      }}
                      disabled={readOnly}
                    >
                      Del
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <footer className="employee-exchange__footer">
            Uses buy leg: desk sells to customer.
          </footer>
        </section>
        </div>
      </div>

      {session?.user.id && (
        <section className="employee-exchange__balances-tier" aria-label="Wallet balances">
          <div className="employee-exchange__balances-tier-head">
            <span className="employee-exchange__tier-label">Balances</span>
          </div>
          {loadingBalances ? (
            <p className="employee-exchange__hint">Loading balances…</p>
          ) : balanceRows.length === 0 ? (
            <p className="employee-exchange__hint">No balance rows yet.</p>
          ) : (
            <div className="employee-exchange__balances-strip">
              {balanceRows.map((row) => (
                <div className="employee-exchange__balance-item" key={row.currency_code}>
                  <span className="employee-exchange__balance-code">{row.currency_code}</span>
                  <span className="employee-exchange__balance-num">
                    {row.amount.toLocaleString("en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 8,
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="employee-exchange__status-row">
        <span
          className={
            balanced
              ? "employee-exchange__status employee-exchange__status--ok"
              : "employee-exchange__status employee-exchange__status--bad"
          }
        >
          Status: {balanced ? "Balanced" : "Unbalanced"} (delta USD {(sellTotalUsd - buyTotalUsd).toFixed(2)})
        </span>
        <span className="employee-exchange__status">
          Sell target from Buy: {buyTotalUsd.toFixed(2)} · Buy target from Sell: {sellTotalUsd.toFixed(2)}
        </span>
      </div>

      {readOnly && viewOk && (
        <p className="employee-exchange__hint">View-only: Exchange CanEdit is off for this role.</p>
      )}
      {error && <p className="employee-exchange__warn">{error}</p>}
      {okMsg && <p className="employee-exchange__hint">{okMsg}</p>}
    </div>
  );
}
