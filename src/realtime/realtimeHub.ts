/** Lightweight pub/sub for cross-screen refresh (replace with Supabase Realtime later). */
export const realtimeHub = new EventTarget();

export const REALTIME_EVENTS = {
  walletsRefresh: "cs:wallets-refresh",
  balancesRefresh: "cs:balances-refresh",
  shiftsRefresh: "cs:shifts-refresh",
  transfersRefresh: "cs:transfers-refresh",
  auditRefresh: "cs:audit-refresh",
  exchangeCommitted: "cs:exchange-committed",
} as const;

export function emitRealtime(name: string, detail?: unknown): void {
  realtimeHub.dispatchEvent(new CustomEvent(name, { detail }));
}
