import { discardCredentialToken, hasCredentialToken, takeCredentialToken } from "./credentialLink";

/**
 * Email-change-specific access to the shared
 * one-time credential lifecycle.
 */

export function hasEmailChangeToken(): boolean {
  return hasCredentialToken("email-change");
}

export function takeEmailChangeToken(): string | null {
  return takeCredentialToken("email-change");
}

export function discardEmailChangeToken(): void {
  discardCredentialToken("email-change");
}
