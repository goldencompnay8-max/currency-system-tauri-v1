import type { AppRole } from "../types/app";

const KEY = "currency_system_session_v1";

export type PersistedSession = {
  userId: string;
  displayName: string;
  role: AppRole;
};

export function readPersistedSession(): PersistedSession | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedSession;
    if (
      typeof parsed?.userId === "string" &&
      typeof parsed?.displayName === "string" &&
      typeof parsed?.role === "string"
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function writePersistedSession(data: PersistedSession): void {
  localStorage.setItem(KEY, JSON.stringify(data));
}

export function clearPersistedSession(): void {
  localStorage.removeItem(KEY);
}
