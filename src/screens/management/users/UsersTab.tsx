import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../../contexts/AuthContext";
import { canEditSetupTabs } from "../../../lib/managementVisibility";
import { creatableRoles } from "../../../lib/roleOptions";
import { supabase } from "../../../lib/supabase";
import type { AppRole } from "../../../types/app";
import "./UsersTab.css";

type CompanyOpt = { id: string; name: string };

type UserRow = {
  id: string;
  display_name: string;
  role: AppRole;
  company_id: string | null;
  company_name: string;
};

export function UsersTab() {
  const { getResource, session } = useAuth();
  const get = (r: string) => getResource(r);
  const canEdit = canEditSetupTabs(get);
  const creatorRole = session?.user.role ?? "employee";
  const creatorCompanyId = session?.user.company_id ?? null;

  const roles = useMemo(() => creatableRoles(creatorRole), [creatorRole]);

  const [companies, setCompanies] = useState<CompanyOpt[]>([]);
  const [rows, setRows] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [displayName, setDisplayName] = useState("");
  const [newRole, setNewRole] = useState<AppRole>("employee");
  const [companyId, setCompanyId] = useState("");
  const [error, setError] = useState<string | null>(null);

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

  const loadUsers = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data: users, error: uerr } = await supabase
      .from("app_user")
      .select("id, display_name, role, company_id")
      .order("display_name");
    if (uerr) {
      setError(uerr.message);
      setLoading(false);
      return;
    }
    setError(null);

    const list = (users ?? []) as {
      id: string;
      display_name: string;
      role: AppRole;
      company_id: string | null;
    }[];
    const cids = [...new Set(list.map((u) => u.company_id).filter(Boolean))] as string[];
    let nameById = new Map<string, string>();
    if (cids.length > 0) {
      const { data: comps } = await supabase.from("company").select("id, name").in("id", cids);
      if (comps) {
        nameById = new Map(comps.map((c: { id: string; name: string }) => [c.id, c.name]));
      }
    }

    setRows(
      list.map((u) => ({
        ...u,
        company_name: u.company_id ? (nameById.get(u.company_id) ?? "—") : "—",
      })),
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadCompanies();
  }, [loadCompanies]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    if (roles.length > 0 && !roles.includes(newRole)) {
      setNewRole(roles[0]);
    }
  }, [roles, newRole]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit || !supabase) return;
    const name = displayName.trim();
    if (!name) {
      setError("Enter a display name.");
      return;
    }

    let cid = companyId || null;
    if (creatorRole === "admin" && creatorCompanyId) {
      cid = creatorCompanyId;
    }

    if (newRole === "employee" && !cid) {
      setError("Employees must belong to a company — select a company.");
      return;
    }

    if (!cid) {
      setError("Select a company for this user.");
      return;
    }

    setError(null);
    const { error: ierr } = await supabase.from("app_user").insert({
      display_name: name,
      role: newRole,
      company_id: cid,
      active: true,
    });
    if (ierr) {
      setError(ierr.message);
      return;
    }
    setDisplayName("");
    void loadUsers();
  }

  const hideCompanyPicker = creatorRole === "admin" && creatorCompanyId !== null && companyChoices.length === 1;

  return (
    <section className="mgmt-tab users-tab">
      <h3 className="mgmt-tab__title">Users</h3>
      <p className="mgmt-tab__text">
        New staff are assigned to a company. <strong>Employees</strong> must always belong to a
        company. Admins with a company on their profile can only add users to that company.
      </p>
      <p className="users-tab__meta">Signed in as: {creatorRole}</p>

      {canEdit && roles.length > 0 && companies.length === 0 && (
        <p className="users-tab__warn">Create a company in the Companies tab before adding users.</p>
      )}

      {canEdit && roles.length > 0 && companies.length > 0 && (
        <form className="users-tab__form" onSubmit={(e) => void onCreate(e)}>
          <h4 className="users-tab__form-title">Create user</h4>
          <div className="users-tab__fields">
            <label>
              Display name
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Name"
              />
            </label>
            <label>
              Role
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as AppRole)}
              >
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            {!hideCompanyPicker && (
              <label>
                Company
                <select
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                  required
                >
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
              <span className="users-tab__company-fixed">
                Company: {companyChoices[0]?.name ?? "—"}
              </span>
            )}
            <button type="submit" className="app-button app-button--primary">
              Add user
            </button>
          </div>
        </form>
      )}

      {error && <p className="users-tab__error">{error}</p>}

      <div className="users-tab__table-wrap">
        <table className="users-tab__table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Company</th>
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
                  No users.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.display_name}</td>
                  <td>{r.role}</td>
                  <td>{r.company_name}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!canEdit && (
        <p className="users-tab__ro">View-only: Manager or Admin CanEdit is required to create users.</p>
      )}
    </section>
  );
}
