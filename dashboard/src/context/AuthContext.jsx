import { createContext, useCallback, useEffect, useMemo, useState } from "react";
import { getCurrentUser, login as loginRequest } from "../services/auth";
import { clearSession, readSession, saveSession } from "../services/session";

const AuthContext = createContext(null);
const permits = (user, permission) => {
  if (permission === "driver_entries.manage" && user?.driverEntriesEnabled !== true) return false;
  return Boolean(user?.isPlatformAdmin || user?.permissions?.includes(permission));
};

export function AuthProvider({ children }) {
  const [initialSession] = useState(readSession);
  const [session, setSession] = useState(initialSession);
  const [loading, setLoading] = useState(true);
  const [accessMessage, setAccessMessage] = useState("");

  const logout = useCallback(() => { clearSession(); setSession(null); }, []);
  const login = useCallback(async (email, password) => {
    setAccessMessage("");
    const result = await loginRequest(email, password);
    const provisionalSession = { token: result.token, user: result.user };

    // apiFetch reads the token from storage. Persist it before /me so that
    // the first authenticated request includes Authorization.
    saveSession(provisionalSession);
    try {
      const profile = await getCurrentUser();
      const nextSession = { token: result.token, user: { ...result.user, ...profile } };
      saveSession(nextSession); setSession(nextSession);
      return nextSession.user;
    } catch (error) {
      clearSession();
      throw error;
    }
  }, []);

  useEffect(() => {
    function onDemoExpired(event) {
      if (readSession()?.token !== event.detail.token) return;
      setAccessMessage(event.detail.message);
      logout();
    }
    function onOrganizationReadOnly(event) {
      const current = readSession();
      if (current?.token !== event.detail.token || current.user?.readOnly) return;
      const updated = { ...current, user: { ...current.user, readOnly: true } };
      saveSession(updated);
      setSession(updated);
    }
    window.addEventListener("demo-expired", onDemoExpired);
    window.addEventListener("organization-read-only", onOrganizationReadOnly);
    return () => {
      window.removeEventListener("demo-expired", onDemoExpired);
      window.removeEventListener("organization-read-only", onOrganizationReadOnly);
    };
  }, [logout]);

  useEffect(() => {
    const restore = async () => {
      if (!initialSession?.token) { setLoading(false); return; }
      try {
        const profile = await getCurrentUser();
        const nextSession = { ...initialSession, user: { ...initialSession.user, ...profile } };
        saveSession(nextSession); setSession(nextSession);
      } catch {
        logout();
      } finally { setLoading(false); }
    };
    restore();
  }, [initialSession, logout]);

  const value = useMemo(() => ({
    user: session?.user || null,
    isOrganizationAdmin: Boolean(session?.user?.roles?.includes("Administrator")),
    token: session?.token || null,
    loading,
    accessMessage,
    login,
    logout,
    hasPermission: (permission) => permits(session?.user, permission),
    canWrite: (permission) => !session?.user?.readOnly && permits(session?.user, permission),
  }), [session, loading, login, logout, accessMessage]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthContext;
