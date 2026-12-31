export const MIN_PASSWORD_LENGTH = 15;
export const MAX_PASSWORD_LENGTH = 64;

export type PasswordValidationError = {
  field: "password" | "confirmation";
  message: string;
};

/**
 * Validate a new password and its confirmation.
 *
 * Match the server's Unicode NFC normalization and
 * Unicode code-point length policy.
 *
 * Password blocklist enforcement remains server-side.
 */
export function validateNewPassword(password: string, confirmation: string): PasswordValidationError | null {
  const normalizedPassword = password.normalize("NFC");
  const passwordLength = Array.from(normalizedPassword).length;

  if (passwordLength < MIN_PASSWORD_LENGTH) {
    return {
      field: "password",
      message: `Password must contain at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }

  if (passwordLength > MAX_PASSWORD_LENGTH) {
    return {
      field: "password",
      message: `Password must not exceed ${MAX_PASSWORD_LENGTH} characters.`,
    };
  }

  if (normalizedPassword !== confirmation.normalize("NFC")) {
    return {
      field: "confirmation",
      message: "New passwords don't match.",
    };
  }

  return null;
}
