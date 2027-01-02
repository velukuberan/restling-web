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
import {
  cancelMyEmailChange,
  getMe,
  type ProfileChanges,
  requestMyEmailChange,
  type UserDetail,
  updateMyProfile,
} from "../backend/users";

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

type EmailChangeOperation = "request" | "cancel";

type EmailChangeFeedback = {
  kind: "success" | "error";
  message: string;
  code?: string;
};

type EmailChangeState = {
  sessionId: string;
  operation: EmailChangeOperation | null;
  feedback: EmailChangeFeedback | null;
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
  syncProfileDetails: (updated: UserDetail) => void;

  passwordChanging: boolean;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;

  emailChangeOperation: EmailChangeOperation | null;
  emailChangeFeedback: EmailChangeFeedback | null;

  requestEmailChange: (email: string, currentPassword: string) => Promise<void>;
  cancelEmailChange: () => Promise<void>;
  clearEmailChangeFeedback: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);

  const [status, setStatus] = useState<AuthStatus>(() => (getTokens() ? "loading" : "anonymous"));

  const [endReason, setEndReason] = useState<EndReason | null>(null);

  const [profileSession, setProfileSession] = useState<ProfileSession | null>(null);

  const [pendingProfileUpdate, setPendingProfileUpdate] = useState<PendingProfileUpdate | null>(null);

  const [pendingPasswordChange, setPendingPasswordChange] = useState<string | null>(null);

  const [emailChangeState, setEmailChangeState] = useState<EmailChangeState | null>(null);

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

  /**
   * Prevent overlapping email-change requests and cancellations.
   * Passwords and verification credentials are never retained here.
   */
  const emailChangeInFlight = useRef<EmailChangeState | null>(null);

  const pendingProfileChanges =
    pendingProfileUpdate && pendingProfileUpdate.sessionId === profileSession?.sessionId
      ? pendingProfileUpdate.changes
      : null;

  const passwordChanging = pendingPasswordChange !== null && pendingPasswordChange === profileSession?.sessionId;

  const currentEmailChangeState = emailChangeState?.sessionId === profileSession?.sessionId ? emailChangeState : null;

  const emailChangeOperation = currentEmailChangeState?.operation ?? null;

  const emailChangeFeedback = currentEmailChangeState?.feedback ?? null;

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

      if (!tokens || identityChanged) {
        emailChangeInFlight.current = null;
        setEmailChangeState(null);
      }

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
   * Synchronize the authenticated user's editable profile details
   * using a confirmed server response.
   *
   * Never replace another account's identity or apply a response
   * belonging to a previous authenticated session.
   */
  const syncProfileDetails = useCallback(
    (updated: UserDetail): void => {
      if (
        status !== "authenticated" ||
        !profileSession ||
        profileSession.requestVersion !== profileRequestVersion.current ||
        getTokens()?.sessionId !== profileSession.sessionId
      ) {
        return;
      }

      setUser((current) => {
        if (!current || current.id !== updated.id) {
          return current;
        }

        // Do not replace newer profile information with an older response.
        if (Date.parse(updated.updated_at) < Date.parse(current.updated_at)) {
          return current;
        }

        if (
          current.display_name === updated.display_name &&
          current.job_title === updated.job_title &&
          current.updated_at === updated.updated_at
        ) {
          return current;
        }

        return {
          ...current,
          display_name: updated.display_name,
          job_title: updated.job_title,
          updated_at: updated.updated_at,
        };
      });
    },
    [status, profileSession],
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

  /**
   * Execute an email-change operation within the original authenticated
   * session, retaining its progress and feedback across navigation.
   */
  const performEmailChange = useCallback(
    async (operation: EmailChangeOperation, execute: () => Promise<string>): Promise<void> => {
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

      if (emailChangeInFlight.current?.sessionId === sessionId) {
        throw new BackendError(0, "EMAIL_CHANGE_PENDING", "An email-change operation is already in progress.");
      }

      const pending: EmailChangeState = {
        sessionId,
        operation,
        feedback: null,
      };

      emailChangeInFlight.current = pending;
      setEmailChangeState(pending);

      try {
        const message = await execute();

        if (getTokens()?.sessionId !== sessionId || emailChangeInFlight.current !== pending) {
          throw new SessionExpiredError();
        }

        setEmailChangeState({
          sessionId,
          operation: null,
          feedback: {
            kind: "success",
            message,
          },
        });
      } catch (error) {
        // Never display an old operation's error in a replacement session.
        if (getTokens()?.sessionId === sessionId && emailChangeInFlight.current === pending) {
          let message = "Something went wrong. Please try again.";
          let code: string | undefined;

          if (error instanceof BackendError) {
            code = error.code;
            message = error.message;

            // The server may have completed part or all of the operation
            // before the failure occurred.
            if (
              error.code !== "EMAIL_DELIVERY_UNAVAILABLE" &&
              (error.status === 0 || error.status === 401 || error.status >= 500)
            ) {
              message =
                operation === "request"
                  ? "We could not confirm whether the verification email was sent. Check your inbox before trying again."
                  : "We could not confirm whether the email-change request was cancelled. Please try again.";
            }
          }

          setEmailChangeState({
            sessionId,
            operation: null,
            feedback: {
              kind: "error",
              message,
              code,
            },
          });
        }

        throw error;
      } finally {
        if (emailChangeInFlight.current === pending) {
          emailChangeInFlight.current = null;
        }
      }
    },
    [status, user, profileSession],
  );

  /** Request verification without changing the current login identity. */
  const requestEmailChange = useCallback(
    async (email: string, currentPassword: string): Promise<void> => {
      await performEmailChange("request", async () => {
        const response = await requestMyEmailChange(email, currentPassword);

        if (
          response?.message !== "Email-change verification has been sent." &&
          response?.message !== "Email address is unchanged."
        ) {
          throw new BackendError(
            0,
            "INVALID_EMAIL_CHANGE_RESPONSE",
            "The server returned an unexpected email-change response.",
          );
        }

        return response.message;
      });
    },
    [performEmailChange],
  );

  /** Cancel outstanding email-change verification requests. */
  const cancelEmailChange = useCallback(async (): Promise<void> => {
    await performEmailChange("cancel", async () => {
      await cancelMyEmailChange();

      return "Outstanding email-change requests have been cancelled.";
    });
  }, [performEmailChange]);

  /** Clear feedback without interrupting an active operation. */
  const clearEmailChangeFeedback = useCallback(() => {
    setEmailChangeState((state) => {
      if (!state || state.operation !== null || !state.feedback) {
        return state;
      }

      return {
        ...state,
        feedback: null,
      };
    });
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
      pendingProfileChanges,
      updateProfile,
      syncProfileDetails,
      passwordChanging,
      changePassword,
      emailChangeOperation,
      emailChangeFeedback,
      requestEmailChange,
      cancelEmailChange,
      clearEmailChangeFeedback,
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
      syncProfileDetails,
      passwordChanging,
      changePassword,
      emailChangeOperation,
      emailChangeFeedback,
      requestEmailChange,
      cancelEmailChange,
      clearEmailChangeFeedback,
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
