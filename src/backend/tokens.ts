/**
 * The only place where Restling Server credentials are persisted.
 *
 * Token storage is shared across browser tabs.
 * Credential mutations are coordinated by backend/session.ts.
 */
export type Tokens = {
  accessToken: string;
  refreshToken: string;

  /** Epoch milliseconds when the access token expires. */
  expiresAt: number;

  /** Epoch milliseconds when the login session expires. */
  refreshExpiresAt: number;

  sessionId: string;
};

export type StoredTokens = Tokens & {
  /**
   * A refresh request may have consumed the stored refresh token.
   * A persisted pending marker must never be ignored.
   */
  refreshPending?: boolean;
};

export const TOKENS_KEY = "restling.tokens";

const LEGACY_KEYS = ["apiconsole.session"];

/** Malformed credentials are treated as an unavailable session. */
export function parseTokens(raw: string | null): StoredTokens | null {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<StoredTokens>;

    if (
      typeof parsed.accessToken !== "string" ||
      parsed.accessToken.length === 0 ||
      typeof parsed.refreshToken !== "string" ||
      parsed.refreshToken.length === 0 ||
      typeof parsed.sessionId !== "string" ||
      parsed.sessionId.length === 0 ||
      typeof parsed.expiresAt !== "number" ||
      !Number.isFinite(parsed.expiresAt) ||
      typeof parsed.refreshExpiresAt !== "number" ||
      !Number.isFinite(parsed.refreshExpiresAt)
    ) {
      return null;
    }

    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      expiresAt: parsed.expiresAt,
      refreshExpiresAt: parsed.refreshExpiresAt,
      sessionId: parsed.sessionId,
      refreshPending: parsed.refreshPending === true,
    };
  } catch {
    return null;
  }
}

export function loadTokens(): StoredTokens | null {
  for (const key of LEGACY_KEYS) {
    localStorage.removeItem(key);
  }

  return parseTokens(localStorage.getItem(TOKENS_KEY));
}

/**
 * Storage failures deliberately propagate to the session layer.
 * Credential persistence is required for safe cross-tab coordination.
 */
export function saveTokens(tokens: Tokens | null, refreshPending = false): void {
  if (!tokens) {
    localStorage.removeItem(TOKENS_KEY);
    return;
  }

  const stored: StoredTokens = {
    ...tokens,
    refreshPending,
  };

  localStorage.setItem(TOKENS_KEY, JSON.stringify(stored));
}
