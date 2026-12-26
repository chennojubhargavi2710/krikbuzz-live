import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { getSessionToken, setSessionToken } from "../lib/session.ts";
import { api } from "../lib/api.ts";
import type { AuthUser } from "../shared/types.ts";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  authError: string | null;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, name: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const refreshUser = useCallback(async () => {
    if (!getSessionToken()) {
      setUser(null);
      return;
    }
    try {
      const { user: dbUser } = await api.getMe();
      setUser(dbUser);
      setAuthError(null);
    } catch (err) {
      setSessionToken(null);
      setUser(null);
      setAuthError(err instanceof Error ? err.message : "Session expired.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    const check = async () => {
      if (getSessionToken()) {
        try {
          const { user: dbUser } = await api.getMe();
          if (active) setUser(dbUser);
        } catch {
          setSessionToken(null);
          if (active) setUser(null);
        }
      }
      if (active) setLoading(false);
    };
    void check();
    return () => { active = false; };
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    try {
      const { user: dbUser, token } = await api.login({ email, password });
      setSessionToken(token);
      setUser(dbUser);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid email or password.";
      setAuthError(msg);
      throw err;
    }
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string, name: string) => {
    setAuthError(null);
    try {
      const { user: dbUser, token } = await api.signup({ email, password, name });
      setSessionToken(token);
      setUser(dbUser);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not create account.";
      setAuthError(msg);
      throw err;
    }
  }, []);

  const signOut = useCallback(async () => {
    setSessionToken(null);
    setUser(null);
    setAuthError(null);
  }, []);

  const clearError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider value={{
      user, loading, authError, signInWithEmail, signUpWithEmail,
      signOut, refreshUser, clearError
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
