import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as auth from "../backend/auth";
import { type EndReason, endSession, getTokens, startSession, subscribe } from "../backend/session";
import { getMe, type UserDetail } from "../backend/users";

/**
 * Authentication state exposed to the React application.
 * Credential coordination belongs to backend/session.ts.
 */
export type User = UserDetail;

/**
 * loading:       checking the current session
 * authenticated: signed in
 * anonymous:     signed out
 * offline:       unable to confirm the session with the server
 */
export type AuthStatus = "loading" | "authenticated" | "anonymous" | "offline";

type AuthContextValue = {
  status: AuthStatus;
  user: User | null;
  endReason: EndReason | null;

  signIn: (email: string, password: string) => Promise<void>;
  recoverSession: (recoveryToken: string, sessionId: string) => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => void;

  /** Fake for now: updates the local copy only. */
  updateProfile: (changes: Pick<User, "display_name" | "job_title">) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>(() => (getTokens() ? "loading" : "anonymous"));
  const [endReason, setEndReason] = useState<EndReason | null>(null);

  /**
   * Prevent outdated profile requests from overwriting authentication state
   * after logout or a session change.
   */
  const profileRequestVersion = useRef(0);

  /** Confirm the current session with the server and load its user profile. */
  const loadSession = useCallback(async () => {
    const requestVersion = ++profileRequestVersion.current;
    const tokens = getTokens();

    if (!tokens) {
      setUser(null);
      setStatus("anonymous");
      return;
    }

    const sessionId = tokens.sessionId;

    setUser(null);
    setStatus("loading");

    try {
      const profile = await getMe();

      if (requestVersion !== profileRequestVersion.current || getTokens()?.sessionId !== sessionId) {
        return;
      }

      setUser(profile);
      setEndReason(null);
      setStatus("authenticated");
    } catch {
      if (requestVersion !== profileRequestVersion.current || getTokens()?.sessionId !== sessionId) {
        return;
      }

      // Preserve the session when its profile cannot be confirmed.
      // The user can retry or sign out from the offline screen.
      setStatus("offline");
    }
  }, []);

  useEffect(() => {
    let observedSessionId = getTokens()?.sessionId;

    const unsubscribe = subscribe((tokens, reason, external) => {
      const nextSessionId = tokens?.sessionId;
      const identityChanged = observedSessionId !== nextSessionId;

      observedSessionId = nextSessionId;

      if (!tokens) {
        profileRequestVersion.current += 1;

        setUser(null);
        setStatus("anonymous");
        setEndReason(reason === "expired" ? "expired" : null);

        return;
      }

      if (identityChanged) {
        profileRequestVersion.current += 1;

        setUser(null);
        setEndReason(null);
        setStatus("loading");

        if (external) {
          void loadSession();
        }
      }
    });

    void loadSession();

    return () => {
      unsubscribe();
      profileRequestVersion.current += 1;
    };
  }, [loadSession]);

  /** Authenticate using email and password. */
  const signIn = useCallback(
    async (email: string, password: string) => {
      await startSession(() => auth.login(email, password));
      await loadSession();
    },
    [loadSession],
  );

  /** Authenticate after replacing an existing session. */
  const recoverSession = useCallback(
    async (recoveryToken: string, sessionId: string) => {
      await startSession(() => auth.completeSessionRecovery(recoveryToken, sessionId));

      await loadSession();
    },
    [loadSession],
  );

  const signOut = useCallback(async () => {
    profileRequestVersion.current += 1;

    setUser(null);
    setEndReason(null);
    setStatus("loading");

    try {
      await endSession();
    } finally {
      await loadSession();
    }
  }, [loadSession]);

  const retry = useCallback(() => {
    void loadSession();
  }, [loadSession]);

  const updateProfile = useCallback((changes: Pick<User, "display_name" | "job_title">) => {
    setUser((current) => (current ? { ...current, ...changes } : current));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      endReason,
      signIn,
      recoverSession,
      signOut,
      retry,
      updateProfile,
    }),
    [status, user, endReason, signIn, recoverSession, signOut, retry, updateProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);

  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }

  return ctx;
}

/** "Velu Kuberan" → "VK" */
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
