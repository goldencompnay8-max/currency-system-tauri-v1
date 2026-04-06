import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { supabase } from "../../lib/supabase";
import { REALTIME_EVENTS, realtimeHub } from "../../realtime/realtimeHub";
import "./TransactionsScreen.css";

type TxLine = {
  id: string;
  sort_order: number;
  side: "sell" | "buy";
  currency_code: string;
  amount: number;
  display_rate: number | null;
};

type TxRow = {
  id: string;
  transaction_number: number;
  transacted_at: string;
  note: string | null;
  sell_amount: number;
  buy_amount: number;
  sell_currency: string;
  buy_currency: string;
  sell_rate: number | null;
  buy_rate: number | null;
  transaction_line?: TxLine[] | null;
};

type ShiftBalanceRow = {
  currency_code: string;
  opening_amount: number;
  closing_amount: number | null;
};

type ShiftSnapshot = {
  shiftId: string;
  startedAt: string;
  endedAt: string | null;
  balances: ShiftBalanceRow[];
};

function formatAmount(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const pad = (x: number) => String(x).padStart(2, "0");
  const day = pad(d.getDate());
  const month = pad(d.getMonth() + 1);
  const year = d.getFullYear();
  const h = pad(d.getHours());
  const min = pad(d.getMinutes());
  const sec = pad(d.getSeconds());
  return `${day}/${month}/${year} ${h}:${min}:${sec}`;
}

function formatRate(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
}

/** Resolve which shift’s transactions to show: open shift first, else last closed shift for this user. */
async function resolveShiftScopeForUser(
  appUserId: string,
): Promise<{ shiftId: string | null; hint: string }> {
  if (!supabase) return { shiftId: null, hint: "" };
  const { data: openShift, error: oErr } = await supabase
    .from("cashier_shift")
    .select("id")
    .eq("app_user_id", appUserId)
    .is("ended_at", null)
    .maybeSingle();
  if (oErr) return { shiftId: null, hint: "" };
  if (openShift?.id) {
    return { shiftId: openShift.id, hint: "Showing transactions for your current open shift." };
  }
  const { data: lastClosed, error: lErr } = await supabase
    .from("cashier_shift")
    .select("id, ended_at")
    .eq("app_user_id", appUserId)
    .not("ended_at", "is", null)
    .order("ended_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lErr || !lastClosed?.id) {
    return {
      shiftId: null,
      hint: "No shift yet — open a shift under Management → Shifts to record exchanges.",
    };
  }
  return {
    shiftId: lastClosed.id,
    hint: "No open shift — showing your last closed shift only.",
  };
}

type BeginningLine = {
  key: string;
  timeIso: string;
  currency_code: string;
  amount: number;
  source: "shift" | "admin";
};

/** Shift opening (one line per currency at shift start) + admin adds in `wallet_balance_entry` during the shift. */
function buildBeginningLedgerLines(
  startedAt: string,
  balances: ShiftBalanceRow[],
  entries: Array<{ id: string; currency_code: string; amount: number; created_at: string }>,
): BeginningLine[] {
  const lines: BeginningLine[] = [];
  for (const b of balances) {
    lines.push({
      key: `shift-open-${b.currency_code}`,
      timeIso: startedAt,
      currency_code: b.currency_code,
      amount: b.opening_amount,
      source: "shift",
    });
  }
  for (const e of entries) {
    lines.push({
      key: e.id,
      timeIso: e.created_at,
      currency_code: e.currency_code,
      amount: Number(e.amount),
      source: "admin",
    });
  }
  lines.sort((a, b) => {
    const ta = new Date(a.timeIso).getTime();
    const tb = new Date(b.timeIso).getTime();
    if (ta !== tb) return ta - tb;
    if (a.source !== b.source) return a.source === "shift" ? -1 : 1;
    return a.currency_code.localeCompare(b.currency_code);
  });
  return lines;
}

/** End balance: one row per currency — live wallet if shift open, else saved closing. */
function buildEndBalanceRows(
  snap: ShiftSnapshot,
  walletByCurrency: Record<string, number>,
): Array<{ currency_code: string; end: number }> {
  const shiftOpen = snap.endedAt == null;
  const fromBal = new Map(snap.balances.map((b) => [b.currency_code, b]));
  const codes = new Set<string>([...fromBal.keys(), ...Object.keys(walletByCurrency)]);
  return [...codes]
    .sort((a, b) => a.localeCompare(b))
    .map((ccy) => {
      const b = fromBal.get(ccy);
      const end = shiftOpen
        ? walletByCurrency[ccy] ?? 0
        : b?.closing_amount == null || !Number.isFinite(b.closing_amount)
          ? 0
          : b.closing_amount;
      return { currency_code: ccy, end };
    });
}

function BeginningBalanceTable({ lines }: { lines: BeginningLine[] }) {
  return (
    <div className="transactions__balance-panel">
      <table className="transactions__balance-table transactions__balance-table--beginning">
        <thead>
          <tr>
            <th className="transactions__balance-title" colSpan={3}>
              Beginning balance
            </th>
          </tr>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Currency</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lines.length === 0 ? (
            <tr>
              <td colSpan={3} className="transactions__balance-empty">
                —
              </td>
            </tr>
          ) : (
            lines.map((r) => (
              <tr key={r.key}>
                <td className="transactions__balance-time">{formatDateTime(r.timeIso)}</td>
                <td>{r.currency_code}</td>
                <td className="transactions__balance-num">{formatAmount(r.amount)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function EndBalanceMiniTable({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="transactions__balance-panel">
      <table className="transactions__balance-table">
        <thead>
          <tr>
            <th className="transactions__balance-title" colSpan={2}>
              {title}
            </th>
          </tr>
          <tr>
            <th scope="col">Currency</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function TransactionsScreen() {
  const { session } = useAuth();
  const [rows, setRows] = useState<TxRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scopeHint, setScopeHint] = useState<string | null>(null);
  const [shiftSnap, setShiftSnap] = useState<ShiftSnapshot | null>(null);
  /** Live wallet (same source as Employee exchange); drives “End balance” while shift is open. */
  const [walletByCurrency, setWalletByCurrency] = useState<Record<string, number>>({});
  /** Shift opening lines + admin `wallet_balance_entry` rows in this shift window. */
  const [beginningLines, setBeginningLines] = useState<BeginningLine[]>([]);

  const load = useCallback(async () => {
    if (!supabase || !session?.user.id) {
      setRows([]);
      setScopeHint(null);
      setShiftSnap(null);
      setWalletByCurrency({});
      setBeginningLines([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    const { shiftId, hint } = await resolveShiftScopeForUser(session.user.id);
    setScopeHint(hint);

    if (!shiftId) {
      setRows([]);
      setShiftSnap(null);
      setWalletByCurrency({});
      setBeginningLines([]);
      setLoading(false);
      return;
    }

    const { data: shiftRow, error: shiftErr } = await supabase
      .from("cashier_shift")
      .select("id, started_at, ended_at")
      .eq("id", shiftId)
      .maybeSingle();
    if (shiftErr) {
      setError(shiftErr.message);
      setShiftSnap(null);
      setBeginningLines([]);
      setWalletByCurrency({});
      setLoading(false);
      return;
    }
    if (!shiftRow?.started_at) {
      setError("Shift not found.");
      setShiftSnap(null);
      setBeginningLines([]);
      setWalletByCurrency({});
      setLoading(false);
      return;
    }

    const { data: balRows, error: balErr } = await supabase
      .from("cashier_shift_balance")
      .select("currency_code, opening_amount, closing_amount")
      .eq("cashier_shift_id", shiftId)
      .order("currency_code");
    if (balErr) {
      setError(balErr.message);
      setShiftSnap(null);
      setBeginningLines([]);
      setWalletByCurrency({});
      setLoading(false);
      return;
    }

    const balances: ShiftBalanceRow[] = (balRows ?? []).map((r) => ({
      currency_code: r.currency_code,
      opening_amount: Number(r.opening_amount),
      closing_amount: r.closing_amount == null ? null : Number(r.closing_amount),
    }));

    let entryQuery = supabase
      .from("wallet_balance_entry")
      .select("id, currency_code, amount, created_at")
      .eq("app_user_id", session.user.id)
      .gte("created_at", shiftRow.started_at);
    if (shiftRow.ended_at) {
      entryQuery = entryQuery.lte("created_at", shiftRow.ended_at);
    }
    const { data: entryData, error: entErr } = await entryQuery.order("created_at", { ascending: true });
    if (entErr) {
      setError(entErr.message);
      setShiftSnap(null);
      setBeginningLines([]);
      setLoading(false);
      return;
    }
    const entryList = (entryData ?? []) as Array<{
      id: string;
      currency_code: string;
      amount: string | number;
      created_at: string;
    }>;
    setBeginningLines(
      buildBeginningLedgerLines(
        shiftRow.started_at,
        balances,
        entryList.map((e) => ({
          id: e.id,
          currency_code: e.currency_code,
          amount: Number(e.amount),
          created_at: e.created_at,
        })),
      ),
    );

    const { data: wbRows, error: wbErr } = await supabase
      .from("wallet_balance")
      .select("currency_code, amount")
      .eq("app_user_id", session.user.id);
    if (wbErr) {
      setError(wbErr.message);
      setBeginningLines([]);
      setLoading(false);
      return;
    }
    const nextWallet: Record<string, number> = {};
    for (const row of wbRows ?? []) {
      const w = row as { currency_code: string; amount: string | number };
      nextWallet[w.currency_code] = Number(w.amount);
    }
    setWalletByCurrency(nextWallet);

    if (shiftRow?.id) {
      setShiftSnap({
        shiftId: shiftRow.id,
        startedAt: shiftRow.started_at,
        endedAt: shiftRow.ended_at,
        balances,
      });
    } else {
      setShiftSnap(null);
      setBeginningLines([]);
    }

    let query = supabase
      .from("transactions")
      .select(
        "id, transaction_number, transacted_at, note, sell_amount, buy_amount, sell_currency, buy_currency, sell_rate, buy_rate, transaction_line ( id, sort_order, side, currency_code, amount, display_rate )",
      )
      .eq("cashier_shift_id", shiftId)
      .order("transacted_at", { ascending: false });

    if (session.user.company_id) {
      query = query.eq("company_id", session.user.company_id);
    }

    const { data, error: qerr } = await query;
    if (qerr) {
      setError(qerr.message);
      setLoading(false);
      return;
    }

    setRows(
      ((data ?? []) as TxRow[]).map((r) => ({
        ...r,
        sell_amount: Number(r.sell_amount),
        buy_amount: Number(r.buy_amount),
        sell_rate: r.sell_rate == null ? null : Number(r.sell_rate),
        buy_rate: r.buy_rate == null ? null : Number(r.buy_rate),
        transaction_line: (r.transaction_line ?? [])
          .map((l) => ({
            ...l,
            amount: Number(l.amount),
            display_rate: l.display_rate == null ? null : Number(l.display_rate),
          }))
          .sort((a, b) => a.sort_order - b.sort_order),
      })),
    );
    setLoading(false);
  }, [session?.user.id, session?.user.company_id]);

  const endBalanceRows = useMemo(() => {
    if (!shiftSnap) return [];
    return buildEndBalanceRows(shiftSnap, walletByCurrency);
  }, [shiftSnap, walletByCurrency]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const handler = () => void load();
    realtimeHub.addEventListener(REALTIME_EVENTS.exchangeCommitted, handler);
    realtimeHub.addEventListener(REALTIME_EVENTS.shiftsRefresh, handler);
    realtimeHub.addEventListener(REALTIME_EVENTS.walletsRefresh, handler);
    return () => {
      realtimeHub.removeEventListener(REALTIME_EVENTS.exchangeCommitted, handler);
      realtimeHub.removeEventListener(REALTIME_EVENTS.shiftsRefresh, handler);
      realtimeHub.removeEventListener(REALTIME_EVENTS.walletsRefresh, handler);
    };
  }, [load]);

  return (
    <div className="transactions">
      <div className="transactions__bar">
        <h2 className="transactions__title">Transactions</h2>
        <button type="button" className="app-button" onClick={() => void load()} disabled={loading}>
          Refresh
        </button>
      </div>

      {scopeHint && <p className="transactions__hint">{scopeHint}</p>}

      {error && <p className="transactions__error">{error}</p>}

      {shiftSnap && session && (
        <section className="transactions__statement" aria-label="Shift balance snapshot">
          <div className="transactions__statement-banner">Account statement</div>
          {/* RTL: cashier on the right, time on the left (same structure as reference layout) */}
          <div className="transactions__statement-meta-row" dir="rtl">
            <span className="transactions__statement-cashier">
              {session.user.display_name} · Cashier
            </span>
            <span className="transactions__statement-label">Date</span>
            <span className="transactions__statement-time">{formatDateTime(shiftSnap.startedAt)}</span>
          </div>

          <div className="transactions__balance-row" dir="rtl">
            <BeginningBalanceTable lines={beginningLines} />
            <EndBalanceMiniTable title="End balance">
              {endBalanceRows.length === 0 ? (
                <tr>
                  <td colSpan={2} className="transactions__balance-empty">
                    —
                  </td>
                </tr>
              ) : (
                endBalanceRows.map((r) => (
                  <tr key={r.currency_code}>
                    <td>{r.currency_code}</td>
                    <td className="transactions__balance-num">{formatAmount(r.end)}</td>
                  </tr>
                ))
              )}
            </EndBalanceMiniTable>
          </div>
        </section>
      )}

      <h3 className="transactions__movement-heading">Movement</h3>

      <div className="transactions__table-wrap">
        <table className="transactions__table">
          <thead>
            <tr>
              <th>transaction_number</th>
              <th>transacted_at</th>
              <th>note</th>
              <th>buy_amount</th>
              <th>sell_amount</th>
              <th>currency</th>
              <th>rate</th>
              <th>difference</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8}>Loading…</td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={8}>No transactions for this shift.</td>
              </tr>
            ) : (
              rows.flatMap((r) => {
                const note = r.note?.trim() ? r.note : "—";
                const lines = r.transaction_line ?? [];
                if (lines.length > 0) {
                  return lines.map((line, idx) => (
                    <tr
                      key={`${r.id}-${line.id}`}
                      className={`transactions__leg transactions__leg--${line.side}`}
                    >
                      {idx === 0 && (
                        <>
                          <td className="transactions__inv" rowSpan={lines.length}>
                            {r.transaction_number.toLocaleString("en-US")}
                          </td>
                          <td className="transactions__when" rowSpan={lines.length}>
                            {formatDateTime(r.transacted_at)}
                          </td>
                          <td className="transactions__note" rowSpan={lines.length}>
                            {note}
                          </td>
                        </>
                      )}
                      <td
                        className={
                          line.side === "buy"
                            ? "transactions__amount"
                            : "transactions__amount transactions__amount--empty"
                        }
                      >
                        {line.side === "buy" ? formatAmount(line.amount) : "\u00a0"}
                      </td>
                      <td
                        className={
                          line.side === "sell"
                            ? "transactions__amount"
                            : "transactions__amount transactions__amount--empty"
                        }
                      >
                        {line.side === "sell" ? formatAmount(line.amount) : "\u00a0"}
                      </td>
                      <td className="transactions__ccy">{line.currency_code}</td>
                      <td className="transactions__rate">{formatRate(line.display_rate)}</td>
                      <td className="transactions__diff">—</td>
                    </tr>
                  ));
                }

                const buyRow = (
                  <tr key={`${r.id}-buy`} className="transactions__leg transactions__leg--buy">
                    <td className="transactions__inv" rowSpan={2}>
                      {r.transaction_number.toLocaleString("en-US")}
                    </td>
                    <td className="transactions__when" rowSpan={2}>
                      {formatDateTime(r.transacted_at)}
                    </td>
                    <td className="transactions__note" rowSpan={2}>
                      {note}
                    </td>
                    <td className="transactions__amount">{formatAmount(r.buy_amount)}</td>
                    <td className="transactions__amount transactions__amount--empty" aria-label="sell (empty on buy row)">
                      &nbsp;
                    </td>
                    <td className="transactions__ccy">{r.buy_currency}</td>
                    <td className="transactions__rate">{formatRate(r.buy_rate)}</td>
                    <td className="transactions__diff">—</td>
                  </tr>
                );
                const sellRow = (
                  <tr key={`${r.id}-sell`} className="transactions__leg transactions__leg--sell">
                    <td className="transactions__amount transactions__amount--empty" aria-label="buy (empty on sell row)">
                      &nbsp;
                    </td>
                    <td className="transactions__amount">{formatAmount(r.sell_amount)}</td>
                    <td className="transactions__ccy">{r.sell_currency}</td>
                    <td className="transactions__rate">{formatRate(r.sell_rate)}</td>
                    <td className="transactions__diff">—</td>
                  </tr>
                );
                return [buyRow, sellRow];
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
