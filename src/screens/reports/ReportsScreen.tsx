import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { RESOURCE } from "../../lib/permissions";
import { supabase } from "../../lib/supabase";
import { REALTIME_EVENTS, realtimeHub } from "../../realtime/realtimeHub";
import "./ReportsScreen.css";

type Row = {
  id: string;
  action: string;
  created_at: string;
  display_name: string;
};

export function ReportsScreen() {
  const { canEdit } = useAuth();
  const reportsEdit = canEdit(RESOURCE.reports);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data: logs, error } = await supabase
      .from("audit_log")
      .select("id, action, created_at, app_user_id")
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) {
      console.error(error);
      setLoading(false);
      return;
    }

    const raw = (logs ?? []) as {
      id: string;
      action: string;
      created_at: string;
      app_user_id: string | null;
    }[];
    const userIds = [...new Set(raw.map((r) => r.app_user_id).filter(Boolean))] as string[];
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
      raw.map((r) => ({
        id: r.id,
        action: r.action,
        created_at: r.created_at,
        display_name: r.app_user_id ? (names.get(r.app_user_id) ?? "—") : "—",
      })),
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const handler = () => void load();
    realtimeHub.addEventListener(REALTIME_EVENTS.auditRefresh, handler);
    return () => realtimeHub.removeEventListener(REALTIME_EVENTS.auditRefresh, handler);
  }, [load]);

  return (
    <div className="reports">
      <div className="reports__bar">
        <h2 className="reports__title">Audit log</h2>
        <button type="button" className="app-button" onClick={() => void load()} disabled={loading}>
          Refresh
        </button>
      </div>
      <p className="reports__hint">
        Read-only screen. CanEdit on Reports exists for future exports; currently{" "}
        {reportsEdit ? "on" : "off"} for this role.
      </p>

      <div className="reports__table-wrap">
        <table className="reports__table">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={3}>
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={3}>
                  No audit entries yet.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.created_at).toLocaleString()}</td>
                  <td>{r.display_name}</td>
                  <td>{r.action}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
