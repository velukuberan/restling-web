const VERIFY_EMAIL_PATH = "/verify-email-change";

// Retain the verification credential only in application memory.
let verificationToken: string | null = null;

/**
 * Convert a direct email verification URL into the corresponding
 * hash route without retaining the credential in the address bar.
 *
 * Must run before the router is initialized.
 */
export function captureEmailChangeLink(): void {
  const url = new URL(window.location.href);

  if (url.pathname !== VERIFY_EMAIL_PATH) {
    return;
  }

  const tokens = url.searchParams.getAll("token");

  verificationToken = tokens.length === 1 && tokens[0].trim() ? tokens[0] : null;

  window.history.replaceState(window.history.state, "", `/#${VERIFY_EMAIL_PATH}`);
}

/** Read credential availability without consuming it. */
export function hasEmailChangeToken(): boolean {
  return verificationToken !== null;
}

/** Retrieve the credential once for an explicit verification attempt. */
export function takeEmailChangeToken(): string | null {
  const token = verificationToken;

  verificationToken = null;

  return token;
}

/** Discard an unused credential when the user leaves the workflow. */
export function discardEmailChangeToken(): void {
  verificationToken = null;
}
