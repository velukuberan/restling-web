import { type FormEvent, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { Button } from "../../components/forms/Button";
import { Field } from "../../components/forms/Field";
import { Section } from "../../components/Section";
import { errorMessage } from "../../lib/format";

export function ChangeEmailPanel() {
  const { requestEmailChange, cancelEmailChange, emailChangeOperation, emailChangeFeedback, clearEmailChangeFeedback } =
    useAuth();

  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [error, setError] = useState("");

  const busy = emailChangeOperation !== null;

  const requesting = emailChangeOperation === "request";
  const cancelling = emailChangeOperation === "cancel";

  const serverEmailError =
    emailChangeFeedback?.kind === "error" &&
    (emailChangeFeedback.code === "INVALID_EMAIL" || emailChangeFeedback.code === "EMAIL_ALREADY_EXISTS")
      ? emailChangeFeedback.message
      : "";

  const serverPasswordError =
    emailChangeFeedback?.kind === "error" && emailChangeFeedback.code === "INVALID_CURRENT_PASSWORD"
      ? emailChangeFeedback.message
      : "";

  const generalError =
    serverEmailError || serverPasswordError
      ? ""
      : emailChangeFeedback?.kind === "error"
        ? emailChangeFeedback.message
        : error;

  const resetFeedback = () => {
    setEmailError("");
    setPasswordError("");
    setError("");
    clearEmailChangeFeedback();
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (busy) return;

    resetFeedback();

    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    const requestedEmail = email.trim();

    const currentPassword = String(form.get("current_password") ?? "");

    if (!requestedEmail) {
      setEmailError("Enter your new email address.");
      return;
    }

    const emailInput = formElement.elements.namedItem("email");

    if (emailInput instanceof HTMLInputElement && emailInput.validity.typeMismatch) {
      setEmailError("Enter a valid email address.");
      return;
    }

    if (!currentPassword) {
      setPasswordError("Enter your current password.");
      return;
    }

    // Clear the password before starting the network operation,
    // while preserving the requested email for a possible retry.
    const passwordInput = formElement.elements.namedItem("current_password");

    if (passwordInput instanceof HTMLInputElement) {
      passwordInput.value = "";
    }

    try {
      await requestEmailChange(requestedEmail, currentPassword);

      setEmail("");
    } catch (err) {
      // AuthContext retains the authoritative operation feedback.
      // This local error is a fallback for rejected submissions.
      setError(errorMessage(err));
    }
  };

  const onCancel = async () => {
    if (busy) return;

    resetFeedback();

    try {
      await cancelEmailChange();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Section
      title="Change email address"
      description="Verify your new email address before changing your login identity."
    >
      <form onSubmit={onSubmit} noValidate aria-busy={busy} className="space-y-4">
        {emailChangeFeedback?.kind === "success" && (
          <p role="status" className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2 text-ok">
            {emailChangeFeedback.message}
          </p>
        )}

        {generalError && (
          <p role="alert" className="rounded-md border border-err/40 bg-err/10 px-3 py-2 text-err">
            {generalError}
          </p>
        )}

        <Field
          label="New email address"
          name="email"
          type="email"
          value={email}
          autoComplete="email"
          required
          disabled={busy}
          error={emailError || serverEmailError}
          onChange={(event) => {
            setEmail(event.target.value);
            resetFeedback();
          }}
        />

        <Field
          label="Current password"
          name="current_password"
          type="password"
          autoComplete="current-password"
          required
          disabled={busy}
          error={passwordError || serverPasswordError}
          onChange={resetFeedback}
        />

        <p className="rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-fg-muted">
          Your current email remains active until you verify the new address. Completing verification will sign you out
          of all active sessions.
        </p>

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
            {cancelling ? "Cancelling…" : "Cancel pending requests"}
          </Button>

          <Button type="submit" disabled={busy}>
            {requesting ? "Sending verification email…" : "Send verification email"}
          </Button>
        </div>
      </form>
    </Section>
  );
}
