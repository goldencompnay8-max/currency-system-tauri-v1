import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { RESOURCE } from "../../lib/permissions";
import { supabase } from "../../lib/supabase";
import { emitRealtime, REALTIME_EVENTS, realtimeHub } from "../../realtime/realtimeHub";
import type { AppRole } from "../../types/app";
import "./TransfersScreen.css";

type Direction = "send" | "receive";

type CompanyOpt = { id: string; name: string };

type Ticket = {
  id: string;
  transfer_number: number | null;
  from_company_id: string | null;
  to_company_id: string | null;
  from_company_available: number | null;
  to_company_available: number | null;
  source_city: string;
  destination_city: string;
  sender_name: string;
  recipient_name: string;
  currency_code: string;
  amount: number;
  fee: number;
  direction: Direction;
  created_at: string;
  app_user_id: string | null;
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function normalizeIso(raw: string): string {
  return raw.trim().toUpperCase().slice(0, 3);
}

async function fetchCompanyTreasury(
  companyId: string,
  currencyCode: string,
): Promise<number | null> {
  if (!supabase || !companyId || currencyCode.length !== 3) return null;
  const { data, error } = await supabase
    .from("company_currency_balance")
    .select("balance")
    .eq("company_id", companyId)
    .eq("currency_code", currencyCode)
    .maybeSingle();
  if (error || !data) return null;
  return Number((data as { balance: string }).balance);
}

export function TransfersScreen() {
  const { canEdit, session } = useAuth();
  const editOk = canEdit(RESOURCE.transfers);
  const role = session?.user.role ?? ("employee" as AppRole);
  const creatorCompanyId = session?.user.company_id ?? null;

  const [companies, setCompanies] = useState<CompanyOpt[]>([]);
  const [rows, setRows] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewFrom, setPreviewFrom] = useState<number | null>(null);
  const [previewTo, setPreviewTo] = useState<number | null>(null);
  const [form, setForm] = useState({
    from_company_id: "",
    to_company_id: "",
    sender_name: "",
    recipient_name: "",
    source_city: "",
    destination_city: "",
    currency_code: "USD",
    amount: "",
    fee: "",
    direction: "send" as Direction,
  });

  const companyChoices = useMemo(() => {
    if (role === "admin" && creatorCompanyId) {
      return companies.filter((c) => c.id === creatorCompanyId);
    }
    return companies;
  }, [companies, role, creatorCompanyId]);

  const companyName = useMemo(() => {
    const m = new Map(companyChoices.map((c) => [c.id, c.name]));
    return (id: string | null) => (id && m.get(id)) ?? "—";
  }, [companyChoices]);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data: compData, error: compErr } = await supabase.from("company").select("id, name").order("name");
    if (compErr) {
      console.error(compErr);
    }
    const raw = (compData ?? []) as CompanyOpt[];
    const filtered =
      role === "admin" && creatorCompanyId ? raw.filter((c) => c.id === creatorCompanyId) : raw;
    setCompanies(filtered);

    const { data, error: qerr } = await supabase
      .from("transfer_ticket")
      .select(
        "id, transfer_number, from_company_id, to_company_id, from_company_available, to_company_available, source_city, destination_city, sender_name, recipient_name, currency_code, amount, fee, direction, created_at, app_user_id",
      )
      .order("created_at", { ascending: false })
      .limit(100);
    setLoading(false);
    if (qerr) {
      console.error(qerr);
      return;
    }
    setRows(
      ((data ?? []) as Ticket[]).map((r) => ({
        ...r,
        transfer_number: r.transfer_number == null ? null : Number(r.transfer_number),
        amount: Number(r.amount),
        fee: r.fee == null ? 0 : Number(r.fee),
        direction: (r.direction === "receive" ? "receive" : "send") as Direction,
        from_company_available:
          r.from_company_available == null ? null : Number(r.from_company_available),
        to_company_available: r.to_company_available == null ? null : Number(r.to_company_available),
      })),
    );
  }, [role, creatorCompanyId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const handler = () => void load();
    realtimeHub.addEventListener(REALTIME_EVENTS.transfersRefresh, handler);
    return () => realtimeHub.removeEventListener(REALTIME_EVENTS.transfersRefresh, handler);
  }, [load]);

  useEffect(() => {
    const ccy = normalizeIso(form.currency_code);
    if (!form.from_company_id || !form.to_company_id || ccy.length !== 3) {
      setPreviewFrom(null);
      setPreviewTo(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const [a, b] = await Promise.all([
        fetchCompanyTreasury(form.from_company_id, ccy),
        fetchCompanyTreasury(form.to_company_id, ccy),
      ]);
      if (!cancelled) {
        setPreviewFrom(a);
        setPreviewTo(b);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [form.from_company_id, form.to_company_id, form.currency_code]);

  useEffect(() => {
    if (companyChoices.length === 1 && !form.from_company_id) {
      const id = companyChoices[0].id;
      setForm((f) => ({
        ...f,
        from_company_id: id,
        to_company_id: f.to_company_id || id,
      }));
    }
  }, [companyChoices, form.from_company_id]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!editOk || !supabase || !session?.user.id) {
      if (!session?.user.id) setError("Not signed in.");
      return;
    }
    const amount = Number(form.amount);
    const fee = form.fee.trim() === "" ? 0 : Number(form.fee);
    const ccy = normalizeIso(form.currency_code);
    const direction = form.direction;
    const fromId = form.from_company_id;
    const toId = form.to_company_id;

    if (!fromId || !toId) {
      setError("Select from company and to company.");
      return;
    }
    if (
      !form.sender_name.trim() ||
      !form.recipient_name.trim() ||
      !form.source_city.trim() ||
      !form.destination_city.trim() ||
      ccy.length !== 3 ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      setError("Enter from/to names, from/to places, a 3-letter currency, and a positive amount.");
      return;
    }
    if (!Number.isFinite(fee) || fee < 0) {
      setError("Fee must be zero or a positive number.");
      return;
    }
    if (direction === "send") {
      if (!Number.isFinite(amount + fee) || amount + fee <= 0) {
        setError("Amount plus fee must be positive.");
        return;
      }
    } else {
      if (amount < fee) {
        setError("For receive, amount must be at least the fee (net credit must be ≥ 0).");
        return;
      }
    }

    const fromSnap = await fetchCompanyTreasury(fromId, ccy);
    const toSnap = await fetchCompanyTreasury(toId, ccy);

    if (direction === "send") {
      if (fromSnap == null || toSnap == null) {
        setError(
          `Send requires a treasury line for ${ccy} at both companies. Add them under Management → Balances.`,
        );
        return;
      }
      const total = amount + fee;
      if (fromSnap < total) {
        setError(
          `Insufficient ${ccy} at from company (available ${fromSnap.toFixed(2)}, need ${total.toFixed(2)} including fee).`,
        );
        return;
      }
    } else {
      if (toSnap == null) {
        setError(
          `To company needs a treasury line for ${ccy}. Add it under Management → Balances.`,
        );
        return;
      }
    }

    const { error: insErr } = await supabase.from("transfer_ticket").insert({
      app_user_id: session.user.id,
      from_company_id: fromId,
      to_company_id: toId,
      from_company_available: fromSnap,
      to_company_available: toSnap,
      sender_name: form.sender_name.trim(),
      recipient_name: form.recipient_name.trim(),
      source_city: form.source_city.trim(),
      destination_city: form.destination_city.trim(),
      currency_code: ccy,
      amount,
      fee,
      direction,
    });
    if (insErr) {
      setError(insErr.message);
      return;
    }

    const nowIso = new Date().toISOString();

    if (direction === "send") {
      const fSnap = fromSnap as number;
      const tSnap = toSnap as number;
      if (fromId === toId) {
        const newBal = fSnap - (amount + fee) + amount;
        const { error: uerr } = await supabase
          .from("company_currency_balance")
          .update({ balance: newBal, updated_at: nowIso })
          .eq("company_id", fromId)
          .eq("currency_code", ccy);
        if (uerr) {
          setError(uerr.message);
          return;
        }
      } else {
        const newFrom = fSnap - (amount + fee);
        const newTo = tSnap + amount;
        const { error: u1 } = await supabase
          .from("company_currency_balance")
          .update({ balance: newFrom, updated_at: nowIso })
          .eq("company_id", fromId)
          .eq("currency_code", ccy);
        if (u1) {
          setError(u1.message);
          return;
        }
        const { error: u2 } = await supabase
          .from("company_currency_balance")
          .update({ balance: newTo, updated_at: nowIso })
          .eq("company_id", toId)
          .eq("currency_code", ccy);
        if (u2) {
          setError(u2.message);
          return;
        }
      }
    } else {
      const net = amount - fee;
      const newTo = (toSnap as number) + net;
      const { error: uerr } = await supabase
        .from("company_currency_balance")
        .update({ balance: newTo, updated_at: nowIso })
        .eq("company_id", toId)
        .eq("currency_code", ccy);
      if (uerr) {
        setError(uerr.message);
        return;
      }
    }

    setForm((f) => ({
      ...f,
      amount: "",
      fee: "",
    }));
    void load();
    emitRealtime(REALTIME_EVENTS.auditRefresh);
    emitRealtime(REALTIME_EVENTS.balancesRefresh);
  }

  const ccyPreview = normalizeIso(form.currency_code);

  return (
    <div className="transfers">
      <div className="transfers__bar">
        <button type="button" className="app-button" onClick={() => void load()} disabled={loading}>
          Refresh
        </button>
      </div>

      <form className="transfers__create" onSubmit={(e) => void onCreate(e)}>
        <h3 className="transfers__create-title">Create transfer</h3>
        {error && <p className="transfers__error">{error}</p>}
        <div className="transfers__fields">
          <select
            value={form.from_company_id}
            onChange={(e) => setForm((f) => ({ ...f, from_company_id: e.target.value }))}
            disabled={!editOk}
            aria-label="From company"
          >
            <option value="">From company</option>
            {companyChoices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={form.to_company_id}
            onChange={(e) => setForm((f) => ({ ...f, to_company_id: e.target.value }))}
            disabled={!editOk}
            aria-label="To company"
          >
            <option value="">To company</option>
            {companyChoices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            placeholder="From who (sender)"
            value={form.sender_name}
            onChange={(e) => setForm((f) => ({ ...f, sender_name: e.target.value }))}
            disabled={!editOk}
          />
          <input
            placeholder="To who (recipient)"
            value={form.recipient_name}
            onChange={(e) => setForm((f) => ({ ...f, recipient_name: e.target.value }))}
            disabled={!editOk}
          />
          <input
            placeholder="From place"
            value={form.source_city}
            onChange={(e) => setForm((f) => ({ ...f, source_city: e.target.value }))}
            disabled={!editOk}
          />
          <input
            placeholder="To place"
            value={form.destination_city}
            onChange={(e) => setForm((f) => ({ ...f, destination_city: e.target.value }))}
            disabled={!editOk}
          />
          <input
            placeholder="Currency (ISO)"
            value={form.currency_code}
            onChange={(e) => setForm((f) => ({ ...f, currency_code: e.target.value }))}
            disabled={!editOk}
          />
          <input
            placeholder="Amount"
            value={form.amount}
            onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
            disabled={!editOk}
          />
          <input
            placeholder="Fee (optional)"
            value={form.fee}
            onChange={(e) => setForm((f) => ({ ...f, fee: e.target.value }))}
            disabled={!editOk}
          />
          <select
            value={form.direction}
            onChange={(e) => setForm((f) => ({ ...f, direction: e.target.value as Direction }))}
            disabled={!editOk}
            aria-label="Send or receive"
          >
            <option value="send">Send</option>
            <option value="receive">Receive</option>
          </select>
          <button type="submit" className="app-button app-button--primary" disabled={!editOk}>
            Add
          </button>
        </div>
        {form.from_company_id && form.to_company_id && ccyPreview.length === 3 && (
          <p className="transfers__availability">
            Available from company:{" "}
            {previewFrom == null ? "—" : previewFrom.toLocaleString("en-US", { minimumFractionDigits: 2 })}{" "}
            {ccyPreview} · Available to company:{" "}
            {previewTo == null ? "—" : previewTo.toLocaleString("en-US", { minimumFractionDigits: 2 })}{" "}
            {ccyPreview}
          </p>
        )}
        {!editOk && (
          <p className="transfers__note">View-only: Transfers CanEdit is off for this role.</p>
        )}
      </form>

      <div className="transfers__table-wrap">
        <table className="transfers__table">
          <thead>
            <tr>
              <th>#</th>
              <th>Date</th>
              <th>Time</th>
              <th>From company</th>
              <th>To company</th>
              <th>Avail. (from)</th>
              <th>Avail. (to)</th>
              <th>From who</th>
              <th>To who</th>
              <th>From place</th>
              <th>To place</th>
              <th>Amount</th>
              <th>Fee</th>
              <th>Currency</th>
              <th>Send / receive</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={15}>
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={15}>
                  No transfer tickets.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.transfer_number == null ? "—" : r.transfer_number}</td>
                  <td>{formatDate(r.created_at)}</td>
                  <td>{formatTime(r.created_at)}</td>
                  <td>{companyName(r.from_company_id)}</td>
                  <td>{companyName(r.to_company_id)}</td>
                  <td>
                    {r.from_company_available == null
                      ? "—"
                      : r.from_company_available.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                  </td>
                  <td>
                    {r.to_company_available == null
                      ? "—"
                      : r.to_company_available.toLocaleString("en-US", { minimumFractionDigits: 2 })}
                  </td>
                  <td>{r.sender_name || "—"}</td>
                  <td>{r.recipient_name || "—"}</td>
                  <td>{r.source_city}</td>
                  <td>{r.destination_city}</td>
                  <td>{Number(r.amount).toFixed(2)}</td>
                  <td>{Number(r.fee).toFixed(2)}</td>
                  <td>{r.currency_code}</td>
                  <td>{r.direction === "send" ? "Send" : "Receive"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
