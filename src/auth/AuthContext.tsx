import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as auth from "../backend/auth";
import { BackendError } from "../backend/client";
import { type EndReason, getTokens, SessionExpiredError, setSession, subscribe, toTokens } from "../backend/session";
import { getMe, type UserDetail } from "../backend/users";

/**
 * Sign-in and session recovery talk to Restling Server.
 * The session layer (backend/session.ts) maintains the authenticated session.
 * Profile updates are still local-only in this UI.
 */
export type User = UserDetail;

/**
 * loading:       checking a saved session on startup
 * authenticated: signed in
 * anonymous:     signed out (see endReason for why)
 * offline:       we have a session but couldn't reach the server to confirm it; the user can retry
 */
export type AuthStatus = "loading" | "authenticated" | "anonymous" | "offline";

type AuthContextValue = {
  status: AuthStatus;
  user: User | null;

  /** Set when the session ended on its own (e.g. "expired"), so the login page can say why. */
  endReason: EndReason | null;

  signIn: (email: string, password: string) => Promise<void>;
  recoverSession: (recoveryToken: string, sessionId: string) => Promise<void>;
  signOut: () => Promise<void>;

  /** Try again to confirm the saved session (from the offline screen). */
  retry: () => void;

  /** Fake for now: updates the local copy only. */
  updateProfile: (changes: Pick<User, "display_name" | "job_title">) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>(() => (getTokens() ? "loading" : "anonymous"));
  const [endReason, setEndReason] = useState<EndReason | null>(null);

  const statusRef = useRef(status);
  statusRef.current = status;

  /** Confirm the current session with the server and load the user. */
  const loadSession = useCallback(async () => {
    if (!getTokens()) {
      setStatus("anonymous");
      return;
    }

    setStatus("loading");

    try {
      setUser(await getMe());
      setEndReason(null);
      setStatus("authenticated");
    } catch (error) {
      if (error instanceof SessionExpiredError) return;

      // Keep the tokens when the server is unreachable.
      setStatus("offline");
    }
  }, []);

  // Startup, plus: follow session changes made by the session layer or by another tab.
  useEffect(() => {
    void loadSession();

    return subscribe((tokens, reason, external) => {
      if (!tokens) {
        setUser(null);
        setStatus("anonymous");

        if (reason === "expired") {
          setEndReason("expired");
        }

        return;
      }

      // Signed in from another tab while this one was signed out.
      if (external && statusRef.current === "anonymous") {
        void loadSession();
      }
    });
  }, [loadSession]);

  /** Establish an authenticated session after login or session recovery. */
  const establishSession = useCallback(async (data: auth.LoginTokenData) => {
    setSession(toTokens(data));

    try {
      setUser(await getMe());
    } catch (error) {
      setSession(null);
      throw error;
    }

    setEndReason(null);
    setStatus("authenticated");
  }, []);

  /** Authenticate using email and password. */
  const signIn = useCallback(
    async (email: string, password: string) => {
      const data = await auth.login(email, password);
      await establishSession(data);
    },
    [establishSession],
  );

  /** Replace an existing session using a restricted recovery credential. */
  const recoverSession = useCallback(
    async (recoveryToken: string, sessionId: string) => {
      const data = await auth.completeSessionRecovery(recoveryToken, sessionId);
      await establishSession(data);
    },
    [establishSession],
  );

  const signOut = useCallback(async () => {
    const accessToken = getTokens()?.accessToken;

    // Sign out locally even if the server cannot be reached.
    setSession(null, "signed-out");
    setEndReason(null);

    if (accessToken) {
      await auth.logout(accessToken).catch((error: unknown) => {
        if (!(error instanceof BackendError)) throw error;
      });
    }
  }, []);

  const retry = useCallback(() => void loadSession(), [loadSession]);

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
