import { type FormEvent, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { discardCredentialToken, hasCredentialToken, takeCredentialToken } from "../auth/credentialLink";
import { resetPassword } from "../backend/auth";
import { BackendError } from "../backend/client";
import { Button } from "../components/forms/Button";
import { Field } from "../components/forms/Field";
import { validateNewPassword } from "../lib/passwordValidation";
import { AuthLayout } from "./AuthLayout";

type ResetStatus = "ready" | "missing" | "submitting" | "success" | "invalid" | "unconfirmed";

const PURPOSE = "password-reset";

export function ResetPasswordPage() {
  const { status: authStatus, retry } = useAuth();
  const navigate = useNavigate();

  const [status, setStatus] = useState<ResetStatus>(() => (hasCredentialToken(PURPOSE) ? "ready" : "missing"));

  const [passwordError, setPasswordError] = useState("");
  const [confirmationError, setConfirmationError] = useState("");

  const requestInFlight = useRef(false);

  /**
   * Retain a credential for an explicit retry only after
   * a definite password-policy rejection.
   */
  const retryToken = useRef<string | null>(null);

  const submitting = status === "submitting";

  const clearErrors = () => {
    setPasswordError("");
    setConfirmationError("");
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (status !== "ready" || requestInFlight.current) {
      return;
    }

    clearErrors();

    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    const newPassword = String(form.get("new_password") ?? "");
    const confirmation = String(form.get("confirm_password") ?? "");

    const validationError = validateNewPassword(newPassword, confirmation);

    if (validationError) {
      if (validationError.field === "password") {
        setPasswordError(validationError.message);
      } else {
        setConfirmationError(validationError.message);
      }

      return;
    }

    const token = retryToken.current ?? takeCredentialToken(PURPOSE);

    // Never retain a credential during an ambiguous operation.
    retryToken.current = null;

    if (!token) {
      setStatus("missing");
      return;
    }

    requestInFlight.current = true;
    setStatus("submitting");

    // Clear sensitive inputs before sending the request.
    formElement.reset();

    let revalidateSession = true;

    try {
      const response = await resetPassword(token, newPassword);

      if (typeof response?.message !== "string" || !response.message.trim()) {
        setStatus("unconfirmed");
        return;
      }

      setStatus("success");
    } catch (err) {
      if (err instanceof BackendError) {
        if (err.status === 422 && err.code === "PASSWORD_POLICY_VIOLATION") {
          // The server guarantees that a password-policy
          // rejection does not consume the reset credential.
          retryToken.current = token;
          revalidateSession = false;

          setPasswordError("Choose a password that meets the required policy and is not commonly used.");

          setStatus("ready");
          return;
        }

        if (err.status === 400 && err.code === "INVALID_RESET_TOKEN") {
          setStatus("invalid");
          revalidateSession = false;
          return;
        }
      }

      // The password may already have been changed.
      // Never replay an ambiguous reset operation automatically.
      setStatus("unconfirmed");
    } finally {
      requestInFlight.current = false;

      if (revalidateSession) {
        // Revalidate whichever account is currently signed in.
        // Preserve an unrelated account's valid session.
        retry();
      }
    }
  };

  const onContinue = () => {
    retryToken.current = null;
    discardCredentialToken(PURPOSE);

    navigate(authStatus === "anonymous" ? "/login" : "/", { replace: true });
  };

  return (
    <AuthLayout title="Reset password" subtitle="Choose a new password" footer={null}>
      <div className="space-y-4" aria-busy={submitting}>
        {(status === "ready" || submitting) && (
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <p className="text-fg-muted">Use 15–64 characters. Spaces and passphrases are allowed.</p>

            <Field
              label="New password"
              name="new_password"
              type="password"
              autoComplete="new-password"
              required
              autoFocus
              disabled={submitting}
              error={passwordError}
              onChange={clearErrors}
            />

            <Field
              label="Confirm new password"
              name="confirm_password"
              type="password"
              autoComplete="new-password"
              required
              disabled={submitting}
              error={confirmationError}
              onChange={clearErrors}
            />

            <p className="rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-fg-muted">
              Resetting the password will sign the affected account out of all active sessions.
            </p>

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Resetting password…" : "Reset password"}
            </Button>

            <Button className="w-full" variant="secondary" disabled={submitting} onClick={onContinue}>
              Cancel
            </Button>
          </form>
        )}

        {status === "success" && (
          <p role="status" className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2 text-ok">
            Password reset successfully. Sign in using your new password if this was your account.
          </p>
        )}

        {status === "missing" && (
          <p role="alert" className="text-err">
            No password-reset credential is available. Please reopen the original reset link.
          </p>
        )}

        {status === "invalid" && (
          <p role="alert" className="text-err">
            This password-reset link is invalid, expired or already used. Please request a new password reset.
          </p>
        )}

        {status === "unconfirmed" && (
          <p role="alert" className="rounded-md border border-line bg-surface-2 px-3 py-2 text-warn">
            We could not confirm whether your password was reset. Try signing in using your new password. If it has not
            changed, use your previous password.
          </p>
        )}

        {status !== "ready" && !submitting && (
          <Button className="w-full" variant="secondary" disabled={authStatus === "loading"} onClick={onContinue}>
            {authStatus === "loading"
              ? "Checking session…"
              : authStatus === "anonymous"
                ? "Back to sign in"
                : "Continue to application"}
          </Button>
        )}
      </div>
    </AuthLayout>
  );
}
