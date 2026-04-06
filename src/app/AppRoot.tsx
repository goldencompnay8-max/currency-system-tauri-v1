import { useCallback, useEffect, useState } from "react";
import { AuthProvider, useAuth } from "../contexts/AuthContext";
import { initializeDatabaseConnection } from "../lib/dbInit";
import { LoginScreen } from "../screens/login/LoginScreen";
import { MainShell } from "../screens/main-shell/MainShell";
import "../styles/global.css";

type DbPhase = { status: "loading" } | { status: "ready" } | { status: "error"; message: string };

function AppContent() {
  const { session, rehydrating } = useAuth();

  if (rehydrating) {
    return (
      <div className="app-boot">
        <p className="app-boot__text">Restoring session…</p>
      </div>
    );
  }

  if (!session) {
    return <LoginScreen />;
  }

  return <MainShell />;
}

export function AppRoot() {
  const [db, setDb] = useState<DbPhase>({ status: "loading" });

  const runInit = useCallback(() => {
    setDb({ status: "loading" });
    void (async () => {
      const result = await initializeDatabaseConnection();
      if (result.ok) {
        setDb({ status: "ready" });
      } else {
        setDb({ status: "error", message: result.message });
      }
    })();
  }, []);

  useEffect(() => {
    runInit();
  }, [runInit]);

  if (db.status === "loading") {
    return (
      <div className="app-boot">
        <p className="app-boot__text">Connecting to database…</p>
      </div>
    );
  }

  if (db.status === "error") {
    return (
      <div className="app-boot app-boot--error">
        <h1 className="app-boot__title">Database unavailable</h1>
        <p className="app-boot__message">{db.message}</p>
        <button type="button" className="app-button" onClick={runInit}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
