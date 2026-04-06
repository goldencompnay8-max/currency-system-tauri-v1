import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import type { AppUser } from "../../types/app";
import { supabase } from "../../lib/supabase";
import "./LoginScreen.css";

export function LoginScreen() {
  const { loginByUserId } = useAuth();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!supabase) {
        setListError("Supabase is not configured.");
        setLoadingList(false);
        return;
      }
      const { data, error } = await supabase
        .from("app_user")
        .select("id, display_name, role, active")
        .eq("active", true)
        .order("display_name");
      if (cancelled) return;
      if (error) {
        setListError(error.message);
        setLoadingList(false);
        return;
      }
      const rows = (data ?? []) as AppUser[];
      setUsers(rows);
      if (rows.length > 0) setSelectedId(rows[0].id);
      setLoadingList(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const onSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!selectedId) return;
      setLoginError(null);
      setSubmitting(true);
      const result = await loginByUserId(selectedId);
      setSubmitting(false);
      if (!result.ok) {
        setLoginError(result.message);
      }
    },
    [loginByUserId, selectedId],
  );

  return (
    <div className="login-screen">
      <div className="login-screen__card">
        <h1 className="login-screen__title">Currency System</h1>
        <p className="login-screen__subtitle">Sign in by selecting a staff user</p>

        {loadingList && <p className="login-screen__hint">Loading users…</p>}
        {listError && <p className="login-screen__error">{listError}</p>}

        {!loadingList && !listError && users.length === 0 && (
          <p className="login-screen__hint">No active users in the database.</p>
        )}

        {!loadingList && users.length > 0 && (
          <form className="login-screen__form" onSubmit={(e) => void onSubmit(e)}>
            <label className="login-screen__label" htmlFor="user-select">
              User
            </label>
            <select
              id="user-select"
              className="login-screen__select"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              disabled={submitting}
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.display_name} ({u.role})
                </option>
              ))}
            </select>

            {loginError && <p className="login-screen__error">{loginError}</p>}

            <button type="submit" className="login-screen__submit" disabled={submitting}>
              {submitting ? "Signing in…" : "Continue"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
