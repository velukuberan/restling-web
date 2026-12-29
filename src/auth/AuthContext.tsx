import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as auth from "../backend/auth";
import { BackendError } from "../backend/client";
import {
  changeSessionPassword,
  type EndReason,
  endSession,
  getTokens,
  SessionExpiredError,
  startSession,
  subscribe,
} from "../backend/session";
import { getMe, type ProfileChanges, type UserDetail, updateMyProfile } from "../backend/users";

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

type ProfileSession = {
  sessionId: string;
  requestVersion: number;
};

type PendingProfileUpdate = {
  sessionId: string;
  changes: ProfileChanges;
};

type AuthContextValue = {
  status: AuthStatus;
  user: User | null;
  endReason: EndReason | null;

  signIn: (email: string, password: string) => Promise<void>;
  recoverSession: (recoveryToken: string, sessionId: string) => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => void;

  pendingProfileChanges: ProfileChanges | null;
  updateProfile: (changes: ProfileChanges) => Promise<User>;

  passwordChanging: boolean;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);

  const [status, setStatus] = useState<AuthStatus>(() => (getTokens() ? "loading" : "anonymous"));

  const [endReason, setEndReason] = useState<EndReason | null>(null);

  const [profileSession, setProfileSession] = useState<ProfileSession | null>(null);

  const [pendingProfileUpdate, setPendingProfileUpdate] = useState<PendingProfileUpdate | null>(null);

  const [pendingPasswordChange, setPendingPasswordChange] = useState<string | null>(null);

  /**
   * Prevent outdated profile requests from overwriting
   * authentication state after logout or a session change.
   */
  const profileRequestVersion = useRef(0);

  /**
   * Prevent overlapping profile updates within the same session,
   * even when the profile form is unmounted and recreated.
   */
  const profileUpdateInFlight = useRef<PendingProfileUpdate | null>(null);

  /**
   * Prevent overlapping password changes within the same session.
   * Only the session identifier is retained here.
   */
  const passwordChangeInFlight = useRef<string | null>(null);

  const pendingProfileChanges =
    pendingProfileUpdate && pendingProfileUpdate.sessionId === profileSession?.sessionId
      ? pendingProfileUpdate.changes
      : null;

  const passwordChanging = pendingPasswordChange !== null && pendingPasswordChange === profileSession?.sessionId;

  /** Confirm the current session and load its user profile. */
  const loadSession = useCallback(async () => {
    const requestVersion = ++profileRequestVersion.current;
    const tokens = getTokens();

    setProfileSession(null);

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
      setProfileSession({
        sessionId,
        requestVersion,
      });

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
        setProfileSession(null);
        setStatus("anonymous");

        setEndReason(
          reason === "expired" || reason === "password-changed" || reason === "password-change-unconfirmed"
            ? reason
            : null,
        );

        return;
      }

      if (identityChanged) {
        profileRequestVersion.current += 1;

        setUser(null);
        setProfileSession(null);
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
    setProfileSession(null);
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

  /**
   * Persist profile changes to the server and replace
   * local profile state with the authoritative response.
   */
  const updateProfile = useCallback(
    async (changes: ProfileChanges): Promise<User> => {
      if (
        status !== "authenticated" ||
        !user ||
        !profileSession ||
        profileSession.requestVersion !== profileRequestVersion.current ||
        getTokens()?.sessionId !== profileSession.sessionId
      ) {
        throw new SessionExpiredError();
      }

      if (profileUpdateInFlight.current?.sessionId === profileSession.sessionId) {
        throw new BackendError(0, "PROFILE_UPDATE_PENDING", "A profile update is already in progress.");
      }

      const operation: PendingProfileUpdate = {
        sessionId: profileSession.sessionId,
        changes,
      };

      profileUpdateInFlight.current = operation;
      setPendingProfileUpdate(operation);

      try {
        const updated = await updateMyProfile(changes);

        // Never apply a response belonging to a previous session.
        if (
          profileSession.requestVersion !== profileRequestVersion.current ||
          getTokens()?.sessionId !== profileSession.sessionId
        ) {
          throw new SessionExpiredError();
        }

        if (updated.id !== user.id) {
          throw new Error("The server returned an unexpected user profile.");
        }

        setUser(updated);

        return updated;
      } finally {
        // An older operation must not clear a newer session's pending update.
        if (profileUpdateInFlight.current === operation) {
          profileUpdateInFlight.current = null;
          setPendingProfileUpdate(null);
        }
      }
    },
    [status, user, profileSession],
  );

  /**
   * Change the authenticated user's password without allowing
   * navigation to reset the pending operation.
   */
  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<void> => {
      if (
        status !== "authenticated" ||
        !user ||
        !profileSession ||
        profileSession.requestVersion !== profileRequestVersion.current ||
        getTokens()?.sessionId !== profileSession.sessionId
      ) {
        throw new SessionExpiredError();
      }

      const sessionId = profileSession.sessionId;

      if (passwordChangeInFlight.current === sessionId) {
        throw new BackendError(0, "PASSWORD_CHANGE_PENDING", "A password change is already in progress.");
      }

      passwordChangeInFlight.current = sessionId;
      setPendingPasswordChange(sessionId);

      try {
        await changeSessionPassword(sessionId, currentPassword, newPassword);
      } finally {
        // Do not clear a replacement session's pending operation.
        if (passwordChangeInFlight.current === sessionId) {
          passwordChangeInFlight.current = null;
          setPendingPasswordChange(null);
        }
      }
    },
    [status, user, profileSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      endReason,
      signIn,
      recoverSession,
      signOut,
      retry,
      pendingProfileChanges,
      updateProfile,
      passwordChanging,
      changePassword,
    }),
    [
      status,
      user,
      endReason,
      signIn,
      recoverSession,
      signOut,
      retry,
      pendingProfileChanges,
      updateProfile,
      passwordChanging,
      changePassword,
    ],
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
