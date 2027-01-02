/**
 * Owns the authenticated session while the application runs.
 *
 * Responsibilities:
 * - Coordinated login, recovery, refresh and logout.
 * - Cross-tab credential synchronization.
 * - Automatic access-token refresh.
 * - Prevention of unintended refresh-token replay.
 * - Session-bound authenticated requests.
 */

import { changePassword, type LoginTokenData, logout, refresh } from "./auth";
import { BackendError, request } from "./client";
import { loadTokens, type StoredTokens, saveTokens, TOKENS_KEY, type Tokens } from "./tokens";

export type EndReason = "signed-out" | "expired" | "password-changed" | "password-change-unconfirmed";

export class SessionExpiredError extends Error {
  constructor() {
    super("Your session has expired. Please sign in again.");
    this.name = "SessionExpiredError";
  }
}

type Listener = (tokens: Tokens | null, reason: EndReason | undefined, external: boolean) => void;

type RefreshOperation = {
  sessionId: string;
  promise: Promise<Tokens>;
};

type AuthRequestOptions = Omit<NonNullable<Parameters<typeof request>[1]>, "token"> & {
  retryOnUnauthorized?: boolean;
};

const REFRESH_EARLY_MS = 60_000;
const LOCK_NAME = "restling.refresh";

const listeners = new Set<Listener>();

let blockedSessionId: string | undefined;
let current: Tokens | null = readStoredTokens();
let inFlight: RefreshOperation | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let dueAt = Number.POSITIVE_INFINITY;

function supportsSessionCoordination(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.locks);
}

function coordinationError(): BackendError {
  return new BackendError(
    0,
    "SESSION_COORDINATION_UNAVAILABLE",
    "This browser does not support safe session coordination.",
  );
}

function readStoredTokens(): StoredTokens | null {
  if (!supportsSessionCoordination()) {
    return null;
  }

  try {
    const stored = loadTokens();

    if (stored && stored.sessionId === blockedSessionId) {
      return null;
    }

    return stored;
  } catch {
    return null;
  }
}

export const getTokens = (): Tokens | null => current;

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

function toTokens(data: LoginTokenData): Tokens {
  const refreshExpiresAt = Date.parse(data.refresh_expires_at);

  if (
    typeof data.access_token !== "string" ||
    data.access_token.length === 0 ||
    typeof data.refresh_token !== "string" ||
    data.refresh_token.length === 0 ||
    typeof data.session_id !== "string" ||
    data.session_id.length === 0 ||
    !Number.isFinite(data.expires_in) ||
    data.expires_in < 0 ||
    !Number.isFinite(refreshExpiresAt)
  ) {
    throw new BackendError(0, "INVALID_TOKEN_RESPONSE", "The server returned invalid session credentials.");
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
    refreshExpiresAt,
    sessionId: data.session_id,
  };
}

/** Update the current tab without writing to shared storage. */
function apply(tokens: Tokens | null, reason?: EndReason, external = false): void {
  current = tokens;

  schedule();

  for (const listener of listeners) {
    listener(tokens, reason, external);
  }
}

/** Re-read current storage instead of trusting possibly stale storage events. */
function syncFromStorage(): StoredTokens | null {
  const stored = readStoredTokens();

  const changed =
    stored?.sessionId !== current?.sessionId ||
    stored?.accessToken !== current?.accessToken ||
    stored?.refreshToken !== current?.refreshToken;

  if (changed) {
    apply(stored, stored ? undefined : "signed-out", true);
  }

  return stored;
}

/** All credential mutations must use the same cross-tab lock. */
function withSessionLock<T>(operation: () => Promise<T>): Promise<T> {
  if (!supportsSessionCoordination()) {
    return Promise.reject(coordinationError());
  }

  return navigator.locks.request(LOCK_NAME, operation);
}

/** Persist credentials before notifying the current tab. */
function commitSession(tokens: Tokens): void {
  saveTokens(tokens);
  blockedSessionId = undefined;
  apply(tokens);
}

/** Clear credentials while holding the session lock. */
function clearSession(reason: EndReason): void {
  const sessionId = current?.sessionId;

  try {
    saveTokens(null);
    blockedSessionId = undefined;
  } catch {
    // If storage cannot be cleared, prevent this tab from restoring it.
    blockedSessionId = sessionId;
  }

  apply(null, reason);
}

function expireSession(): never {
  clearSession("expired");
  throw new SessionExpiredError();
}

/** Require the original session to remain current. */
function requireSession(sessionId: string): StoredTokens {
  const stored = syncFromStorage();

  if (!stored || stored.sessionId !== sessionId) {
    throw new SessionExpiredError();
  }

  return stored;
}

/** Start a session through normal login or session recovery. */
export async function startSession(issueCredentials: () => Promise<LoginTokenData>): Promise<void> {
  await withSessionLock(async () => {
    const existing = syncFromStorage();

    if (existing) {
      throw new BackendError(0, "SESSION_ALREADY_ACTIVE", "Another tab already has an active session.");
    }

    // Check that storage is writable before creating a server session.
    try {
      saveTokens(null);
    } catch {
      throw new BackendError(
        0,
        "SESSION_STORAGE_UNAVAILABLE",
        "Session storage is unavailable. Please enable browser storage.",
      );
    }

    const data = await issueCredentials();
    const tokens = toTokens(data);

    try {
      commitSession(tokens);
    } catch {
      // Avoid keeping a server session that the client could not persist.
      await logout(tokens.accessToken).catch(() => undefined);

      throw new BackendError(0, "SESSION_STORAGE_UNAVAILABLE", "Unable to save your session. Please sign in again.");
    }
  });
}

/**
 * Rotate credentials while holding the session lock.
 * Never reuse a refresh token after an ambiguous refresh outcome.
 */
async function rotateSession(stored: StoredTokens): Promise<Tokens> {
  if (stored.refreshPending || stored.refreshExpiresAt <= Date.now()) {
    expireSession();
  }

  try {
    // Persist intent before sending a request that consumes a refresh token.
    saveTokens(stored, true);

    const data = await refresh(stored.refreshToken);
    const next = toTokens(data);

    if (next.sessionId !== stored.sessionId) {
      expireSession();
    }

    commitSession(next);

    return next;
  } catch {
    // The server may already have consumed the previous refresh credential.
    // Reauthentication is safer than attempting an automatic replay.
    expireSession();
  }
}

async function doRefresh(planned: Tokens): Promise<Tokens> {
  return withSessionLock(async () => {
    const stored = requireSession(planned.sessionId);

    if (stored.refreshPending || stored.refreshExpiresAt <= Date.now()) {
      expireSession();
    }

    // Another request or tab may already have refreshed these credentials.
    if (stored.refreshToken !== planned.refreshToken) {
      return stored;
    }

    return rotateSession(stored);
  });
}

/** Concurrent refresh requests in the same tab share one operation. */
export function refreshTokens(planned: Tokens | null = syncFromStorage()): Promise<Tokens> {
  if (!planned) {
    return Promise.reject(new SessionExpiredError());
  }

  if (inFlight?.sessionId === planned.sessionId) {
    return inFlight.promise;
  }

  const promise = doRefresh(planned).finally(() => {
    if (inFlight?.promise === promise) {
      inFlight = null;
    }
  });

  inFlight = {
    sessionId: planned.sessionId,
    promise,
  };

  return promise;
}

/**
 * End the original session without accidentally signing out a replacement
 * session established by another tab.
 */
export async function endSession(): Promise<void> {
  const planned = current;

  if (!planned) return;

  await withSessionLock(async () => {
    let stored = syncFromStorage();

    if (!stored || stored.sessionId !== planned.sessionId) {
      return;
    }

    // Logout requires a valid access token.
    if (stored.expiresAt <= Date.now()) {
      try {
        stored = await rotateSession(stored);
      } catch (error) {
        if (error instanceof SessionExpiredError) return;
        throw error;
      }
    }

    const accessToken = stored.accessToken;

    // Sign out locally, even if the subsequent server request fails.
    clearSession("signed-out");

    try {
      await logout(accessToken);
    } catch (error) {
      if (!(error instanceof BackendError)) {
        throw error;
      }
    }
  });
}

/**
 * Clear a session that the server has already revoked.
 *
 * Never clear a replacement session established by
 * another browser tab while an operation was in progress.
 */
export async function clearRevokedSession(sessionId: string): Promise<void> {
  await withSessionLock(async () => {
    const stored = syncFromStorage();

    if (stored?.sessionId !== sessionId) {
      return;
    }

    clearSession("expired");
  });
}

/**
 * Change the password while holding the session lock.
 *
 * A successful password change revokes every server session,
 * including the session authenticating this request.
 */
export async function changeSessionPassword(
  sessionId: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await withSessionLock(async () => {
    let stored = requireSession(sessionId);

    if (stored.refreshPending || stored.refreshExpiresAt <= Date.now()) {
      expireSession();
    }

    // Refresh credentials first if the access token is about to expire.
    if (stored.expiresAt - Date.now() < 5_000) {
      await rotateSession(stored);
      stored = requireSession(sessionId);
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await changePassword(stored.accessToken, currentPassword, newPassword);

        // The server has already revoked this session.
        // Do not send an additional logout request.
        clearSession("password-changed");

        return;
      } catch (error) {
        if (error instanceof BackendError && error.status === 401) {
          if (attempt === 1) {
            expireSession();
          }

          await rotateSession(requireSession(sessionId));
          stored = requireSession(sessionId);

          continue;
        }

        // A network or server failure may occur after the
        // password change has already been committed.
        // Never automatically repeat an ambiguous mutation.
        if (error instanceof BackendError && (error.status === 0 || error.status >= 500)) {
          clearSession("password-change-unconfirmed");
        }

        throw error;
      }
    }
  });
}

/**
 * Send an authenticated request and optionally retry once after
 * an authentication failure.
 *
 * Waiting requests must never continue under a different login session.
 * Requests with external side effects can disable automatic replay.
 */
export async function authRequest<T>(
  path: string,
  { retryOnUnauthorized = true, ...options }: AuthRequestOptions = {},
): Promise<T> {
  const planned = current;

  if (!planned) {
    throw new SessionExpiredError();
  }

  const sessionId = planned.sessionId;
  let tokens = requireSession(sessionId);

  if (tokens.refreshExpiresAt <= Date.now() || tokens.expiresAt - Date.now() < 5_000) {
    await refreshTokens(tokens);
    tokens = requireSession(sessionId);
  }

  try {
    const result = await request<T>(path, {
      ...options,
      token: tokens.accessToken,
    });

    requireSession(sessionId);

    return result;
  } catch (error) {
    requireSession(sessionId);

    if (!(error instanceof BackendError) || error.status !== 401) {
      throw error;
    }

    if (!retryOnUnauthorized) {
      // Revalidate the session without repeating the original request.
      await refreshTokens(tokens);
      requireSession(sessionId);

      throw error;
    }
  }

  await refreshTokens(tokens);

  const refreshed = requireSession(sessionId);

  try {
    const result = await request<T>(path, {
      ...options,
      token: refreshed.accessToken,
    });

    requireSession(sessionId);

    return result;
  } catch (error) {
    requireSession(sessionId);

    if (error instanceof BackendError && error.status === 401) {
      await withSessionLock(async () => {
        const stored = syncFromStorage();

        if (stored?.sessionId === sessionId && stored.accessToken === refreshed.accessToken) {
          expireSession();
        }
      });
    }

    throw error;
  }
}

/** Schedule proactive refresh, respecting the session's absolute expiry. */
function schedule(): void {
  clearTimeout(timer);

  dueAt = Number.POSITIVE_INFINITY;

  if (!current) return;

  const now = Date.now();

  const remaining = current.expiresAt - now;
  const sessionRemaining = current.refreshExpiresAt - now;

  let delay = Math.max(0, remaining - REFRESH_EARLY_MS, remaining / 2);

  // Refreshing cannot extend the absolute session lifetime.
  if (current.expiresAt >= current.refreshExpiresAt - 1_000) {
    delay = Math.max(0, sessionRemaining);
  }

  delay = Math.min(delay, Math.max(0, sessionRemaining));

  dueAt = now + delay;

  timer = setTimeout(refreshInBackground, delay);
}

function refreshInBackground(): void {
  const planned = syncFromStorage();

  if (!planned) return;

  // Another tab may have refreshed and rescheduled our timer.
  if (Date.now() < dueAt) {
    clearTimeout(timer);
    timer = setTimeout(refreshInBackground, dueAt - Date.now());
    return;
  }

  void refreshTokens(planned).catch(() => {
    // Never retry an ambiguous refresh operation automatically.
  });
}

/** Recheck credentials when a background or sleeping tab becomes active. */
function onWake(): void {
  if (document.visibilityState !== "visible") return;

  syncFromStorage();

  if (current && Date.now() >= dueAt) {
    refreshInBackground();
  }
}

/** Synchronize credentials after another tab changes shared storage. */
function onStorage(event: StorageEvent): void {
  if (event.key !== TOKENS_KEY && event.key !== null) return;

  syncFromStorage();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", onStorage);
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);

  schedule();
}
