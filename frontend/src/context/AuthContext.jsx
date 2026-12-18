import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import * as authApi from "@/api/auth";
import { onSessionExpired } from "@/api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // status: "loading" (finding out if there is a session) | "authenticated" | "unauthenticated"
  const [state, setState] = useState({ status: "loading", user: null, expired: false });

  useEffect(() => {
    let active = true;
    authApi.restoreSession()
      .then((user) => active && setState({ status: "authenticated", user, expired: false }))
      .catch(() => active && setState({ status: "unauthenticated", user: null, expired: false }));
    return () => { active = false; };
  }, []);

  // A request found the session dead and could not refresh it.
  useEffect(() => onSessionExpired(() => setState({ status: "unauthenticated", user: null, expired: true })), []);

  const signIn = useCallback(async (credentials) => {
    const user = await authApi.login(credentials);
    setState({ status: "authenticated", user, expired: false });
  }, []);

  const signUp = useCallback(async (details) => {
    const user = await authApi.register(details);
    setState({ status: "authenticated", user, expired: false });
  }, []);

  const signOut = useCallback(async () => {
    try { await authApi.logout(); } finally { setState({ status: "unauthenticated", user: null, expired: false }); }
  }, []);

  const setUser = useCallback((user) => setState((s) => ({ ...s, user })), []);

  const value = useMemo(() => ({ ...state, signIn, signUp, signOut, setUser }), [state, signIn, signUp, signOut, setUser]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
