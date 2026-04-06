import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../../contexts/AuthContext";
import { canEditCompanies } from "../../../lib/managementVisibility";
import { supabase } from "../../../lib/supabase";
import "./CompaniesTab.css";

type CompanyRow = {
  id: string;
  name: string;
};

export function CompaniesTab() {
  const { session, getResource } = useAuth();
  const role = session?.user.role ?? "employee";
  const get = (r: string) => getResource(r);
  const canEdit = canEditCompanies(role, get);

  const [rows, setRows] = useState<CompanyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const { data, error: qerr } = await supabase.from("company").select("id, name").order("name");
    setLoading(false);
    if (qerr) {
      setError(qerr.message);
      return;
    }
    setRows(
      (data ?? []).map((r: Record<string, unknown>) => ({
        id: r.id as string,
        name: r.name as string,
      })),
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !supabase) return;
    const n = name.trim();
    if (!n) {
      setError("Enter a company name.");
      return;
    }
    setError(null);
    const { error: ierr } = await supabase.from("company").insert({ name: n });
    if (ierr) {
      setError(ierr.message);
      return;
    }
    setName("");
    void load();
  }

  return (
    <section className="mgmt-tab companies-tab">
      <h3 className="mgmt-tab__title">Companies</h3>
      <p className="mgmt-tab__text">
        Owner, Manager (manager resource), and Admin (admin resource) can create companies. Treasury
        amounts live per currency under <strong>Balances</strong>, not on the company row.
      </p>

      {canEdit && (
        <form className="companies-tab__form" onSubmit={(e) => void onCreate(e)}>
          <h4 className="companies-tab__form-title">Create company</h4>
          <div className="companies-tab__fields">
            <label>
              Name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Company name"
              />
            </label>
            <button type="submit" className="app-button app-button--primary">
              Create
            </button>
          </div>
        </form>
      )}

      {error && <p className="companies-tab__error">{error}</p>}

      <div className="companies-tab__table-wrap">
        <table className="companies-tab__table">
          <thead>
            <tr>
              <th>Name</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td>Loading…</td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td>No companies yet.</td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!canEdit && (
        <p className="companies-tab__ro">View-only: Manager or Admin CanEdit is required to create.</p>
      )}
    </section>
  );
}
