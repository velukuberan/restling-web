/**
 * Supported one-time credential purposes.
 *
 * Keep credentials isolated by purpose so that one workflow
 * cannot accidentally consume another workflow's credential.
 */
export type CredentialPurpose = "email-change" | "password-reset" | "account-activation";

const credentialPaths: Record<CredentialPurpose, string> = {
  "email-change": "/verify-email-change",
  "password-reset": "/reset-password",
  "account-activation": "/activate",
};

const credentials: Record<CredentialPurpose, string | null> = {
  "email-change": null,
  "password-reset": null,
  "account-activation": null,
};

const credentialPurposes: CredentialPurpose[] = ["email-change", "password-reset", "account-activation"];

/**
 * Capture a credential from a direct browser-facing link.
 *
 * Retain it only in application memory and immediately replace
 * the credential-bearing URL with the corresponding hash route.
 *
 * Must run before the router is initialized.
 */
export function captureCredentialLink(): void {
  const url = new URL(window.location.href);

  for (const purpose of credentialPurposes) {
    const path = credentialPaths[purpose];

    if (url.pathname !== path) {
      continue;
    }

    const tokens = url.searchParams.getAll("token");

    credentials[purpose] = tokens.length === 1 && tokens[0].trim() ? tokens[0] : null;

    window.history.replaceState(window.history.state, "", `/#${path}`);

    return;
  }
}

/** Check credential availability without consuming it. */
export function hasCredentialToken(purpose: CredentialPurpose): boolean {
  return credentials[purpose] !== null;
}

/** Transfer the credential to its intended workflow exactly once. */
export function takeCredentialToken(purpose: CredentialPurpose): string | null {
  const token = credentials[purpose];

  credentials[purpose] = null;

  return token;
}

/** Discard an unused credential. */
export function discardCredentialToken(purpose: CredentialPurpose): void {
  credentials[purpose] = null;
}
