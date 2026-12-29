import { type FormEvent, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { BackendError } from "../../backend/client";
import { Button } from "../../components/forms/Button";
import { Field } from "../../components/forms/Field";
import { Section } from "../../components/Section";
import { errorMessage } from "../../lib/format";

const MIN_PASSWORD_LENGTH = 15;
const MAX_PASSWORD_LENGTH = 64;

export function ChangePasswordPanel() {
  const { changePassword, passwordChanging } = useAuth();

  const [error, setError] = useState("");
  const [currentPasswordError, setCurrentPasswordError] = useState("");
  const [newPasswordError, setNewPasswordError] = useState("");
  const [confirmationError, setConfirmationError] = useState("");

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (passwordChanging) return;

    setError("");
    setCurrentPasswordError("");
    setNewPasswordError("");
    setConfirmationError("");

    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    const currentPassword = String(form.get("current_password") ?? "");

    const newPassword = String(form.get("new_password") ?? "");

    const confirmation = String(form.get("confirm_password") ?? "");

    if (!currentPassword) {
      setCurrentPasswordError("Enter your current password.");
      return;
    }

    // Match the server's Unicode normalization and length policy.
    const normalizedPassword = newPassword.normalize("NFC");
    const passwordLength = Array.from(normalizedPassword).length;

    if (passwordLength < MIN_PASSWORD_LENGTH) {
      setNewPasswordError("Password must contain at least 15 characters.");
      return;
    }

    if (passwordLength > MAX_PASSWORD_LENGTH) {
      setNewPasswordError("Password must not exceed 64 characters.");
      return;
    }

    if (normalizedPassword !== confirmation.normalize("NFC")) {
      setConfirmationError("New passwords don't match.");
      return;
    }

    // Clear sensitive inputs before starting the network operation.
    formElement.reset();

    try {
      await changePassword(currentPassword, newPassword);
    } catch (err) {
      if (err instanceof BackendError) {
        if (err.code === "INVALID_CURRENT_PASSWORD") {
          setCurrentPasswordError(err.message);
          return;
        }

        if (err.code === "PASSWORD_UNCHANGED") {
          setNewPasswordError(err.message);
          return;
        }

        if (err.code === "PASSWORD_POLICY_VIOLATION") {
          setNewPasswordError("Choose a password that meets the required policy and is not commonly used.");
          return;
        }
      }

      setError(errorMessage(err));
    }
  };

  return (
    <Section title="Change password" description="Use 15–64 characters. Spaces and passphrases are allowed.">
      <form onSubmit={onSubmit} noValidate aria-busy={passwordChanging} className="space-y-4">
        {error && (
          <p role="alert" className="rounded-md border border-err/40 bg-err/10 px-3 py-2 text-err">
            {error}
          </p>
        )}

        <Field
          label="Current password"
          name="current_password"
          type="password"
          autoComplete="current-password"
          required
          disabled={passwordChanging}
          error={currentPasswordError}
          onChange={() => {
            setCurrentPasswordError("");
            setError("");
          }}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="New password"
            name="new_password"
            type="password"
            autoComplete="new-password"
            required
            disabled={passwordChanging}
            error={newPasswordError}
            onChange={() => {
              setNewPasswordError("");
              setConfirmationError("");
              setError("");
            }}
          />

          <Field
            label="Confirm new password"
            name="confirm_password"
            type="password"
            autoComplete="new-password"
            required
            disabled={passwordChanging}
            error={confirmationError}
            onChange={() => {
              setConfirmationError("");
              setError("");
            }}
          />
        </div>

        <p className="rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-fg-muted">
          Changing your password will sign you out of all active sessions. You will need to sign in again.
        </p>

        <div className="flex justify-end">
          <Button type="submit" variant="secondary" disabled={passwordChanging}>
            {passwordChanging ? "Updating password…" : "Update password"}
          </Button>
        </div>
      </form>
    </Section>
  );
}
