import { supabase } from "./supabase";

export type DbInitResult =
  | { ok: true }
  | { ok: false; message: string };

/**
 * Verifies Supabase is configured and the database answers a trivial query.
 * Call once on application startup.
 */
export async function initializeDatabaseConnection(): Promise<DbInitResult> {
  if (!supabase) {
    return {
      ok: false,
      message:
        "Missing Supabase configuration. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.",
    };
  }

  const { error } = await supabase.from("app_user").select("id").limit(1);
  if (error) {
    const msg = error.message;
    const missingAppTables =
      msg.includes("relation") ||
      msg.includes("schema cache") ||
      /does not exist/i.test(msg);
    return {
      ok: false,
      message: missingAppTables
        ? "Database is missing app tables. In this project folder run: npx supabase db push --include-all (requires supabase link). Or run the SQL file supabase/migrations/20250329000003_app_users_and_permissions.sql in the Supabase SQL Editor."
        : msg,
    };
  }

  return { ok: true };
}
