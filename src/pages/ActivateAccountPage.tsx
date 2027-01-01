import { type FormEvent, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { discardCredentialToken, hasCredentialToken, takeCredentialToken } from "../auth/credentialLink";
import { activateAccount } from "../backend/auth";
import { BackendError } from "../backend/client";
import { Button } from "../components/forms/Button";
import { Field } from "../components/forms/Field";
import { validateNewPassword } from "../lib/passwordValidation";
import { AuthLayout } from "./AuthLayout";

type ActivationStatus = "ready" | "missing" | "submitting" | "success" | "invalid" | "unconfirmed";

const PURPOSE = "account-activation";

export function ActivateAccountPage() {
  const { status: authStatus } = useAuth();

  const navigate = useNavigate();

  const [status, setStatus] = useState<ActivationStatus>(() => (hasCredentialToken(PURPOSE) ? "ready" : "missing"));

  const [passwordError, setPasswordError] = useState("");
  const [confirmationError, setConfirmationError] = useState("");

  const requestInFlight = useRef(false);

  /**
   * Retain the activation credential for an explicit retry
   * only after a definite password-policy rejection.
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

    const password = String(form.get("password") ?? "");

    const confirmation = String(form.get("confirm_password") ?? "");

    const validationError = validateNewPassword(password, confirmation);

    if (validationError) {
      if (validationError.field === "password") {
        setPasswordError(validationError.message);
      } else {
        setConfirmationError(validationError.message);
      }

      return;
    }

    const token = retryToken.current ?? takeCredentialToken(PURPOSE);

    // Do not retain a credential during an ambiguous operation.
    retryToken.current = null;

    if (!token) {
      setStatus("missing");
      return;
    }

    requestInFlight.current = true;
    setStatus("submitting");

    // Clear sensitive inputs before sending the request.
    formElement.reset();

    try {
      const response = await activateAccount(token, password);

      if (typeof response?.message !== "string" || !response.message.trim()) {
        setStatus("unconfirmed");
        return;
      }

      setStatus("success");
    } catch (err) {
      if (err instanceof BackendError) {
        if (err.status === 422 && err.code === "PASSWORD_POLICY_VIOLATION") {
          // Password-policy rejection does not consume
          // an otherwise valid activation credential.
          retryToken.current = token;

          setPasswordError("Choose a password that meets the required policy and is not commonly used.");

          setStatus("ready");
          return;
        }

        if (err.status === 400 && err.code === "INVALID_ACTIVATION_TOKEN") {
          setStatus("invalid");
          return;
        }
      }

      // Activation may have completed even if the
      // response was lost. Never replay automatically.
      setStatus("unconfirmed");
    } finally {
      requestInFlight.current = false;
    }
  };

  const onContinue = () => {
    retryToken.current = null;
    discardCredentialToken(PURPOSE);

    navigate(authStatus === "anonymous" ? "/login" : "/", {
      replace: true,
    });
  };

  return (
    <AuthLayout title="Activate your account" subtitle="Choose a password to get started" footer={null}>
      <div className="space-y-4" aria-busy={submitting}>
        {(status === "ready" || submitting) && (
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <p className="text-fg-muted">Use 15–64 characters. Spaces and passphrases are allowed.</p>

            <Field
              label="Password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              autoFocus
              disabled={submitting}
              error={passwordError}
              onChange={clearErrors}
            />

            <Field
              label="Confirm password"
              name="confirm_password"
              type="password"
              autoComplete="new-password"
              required
              disabled={submitting}
              error={confirmationError}
              onChange={clearErrors}
            />

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Activating account…" : "Activate account"}
            </Button>

            <Button className="w-full" variant="secondary" disabled={submitting} onClick={onContinue}>
              Cancel
            </Button>
          </form>
        )}

        {status === "success" && (
          <p role="status" className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2 text-ok">
            Account activated successfully. You can now sign in using your email address and password.
          </p>
        )}

        {status === "missing" && (
          <p role="alert" className="text-err">
            No activation credential is available. Please reopen the original invitation link.
          </p>
        )}

        {status === "invalid" && (
          <p role="alert" className="text-err">
            This activation link is invalid, expired, revoked or already used. Contact your administrator if you need a
            new invitation.
          </p>
        )}

        {status === "unconfirmed" && (
          <p role="alert" className="rounded-md border border-line bg-surface-2 px-3 py-2 text-warn">
            We could not confirm whether your account was activated. Try signing in using your chosen password. If you
            cannot sign in, reopen the original invitation link or contact your administrator.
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
