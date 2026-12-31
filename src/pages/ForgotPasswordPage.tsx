import { type FormEvent, useRef, useState } from "react";
import { Link } from "react-router";
import { requestPasswordRecovery } from "../backend/auth";
import { BackendError } from "../backend/client";
import { Button } from "../components/forms/Button";
import { Field } from "../components/forms/Field";
import { AuthLayout } from "./AuthLayout";

export function ForgotPasswordPage() {
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [error, setError] = useState("");

  const requestInFlight = useRef(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (requestInFlight.current || submitted) {
      return;
    }

    setEmailError("");
    setError("");

    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    const email = String(form.get("email") ?? "").trim();

    if (!email) {
      setEmailError("Enter your email address.");
      return;
    }

    const emailInput = formElement.elements.namedItem("email");

    if (emailInput instanceof HTMLInputElement && emailInput.validity.typeMismatch) {
      setEmailError("Enter a valid email address.");
      return;
    }

    requestInFlight.current = true;
    setSubmitting(true);

    try {
      const response = await requestPasswordRecovery(email);

      // Reject unexpected response bodies rather than displaying
      // a misleading acknowledgement.
      if (typeof response?.message !== "string" || !response.message.trim()) {
        throw new BackendError(0, "INVALID_PASSWORD_RECOVERY_RESPONSE", "The server returned an unexpected response.");
      }

      // Never infer account existence or successful SMTP delivery.
      setSubmitted(true);
    } catch (err) {
      if (err instanceof BackendError) {
        if (err.code === "PASSWORD_RECOVERY_UNAVAILABLE") {
          setError("Email-based password recovery is unavailable. Contact your administrator.");
          return;
        }

        if (err.status === 422) {
          setEmailError("Enter a valid email address.");
          return;
        }

        if (err.status === 429) {
          setError("Too many requests. Please wait before trying again.");
          return;
        }

        if (err.status === 0 || err.status >= 500) {
          setError("We could not confirm whether your request was accepted. Check your inbox before trying again.");
          return;
        }
      }

      setError("Unable to request password recovery. Please try again.");
    } finally {
      requestInFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Forgot password?"
      subtitle="Recover access to your account"
      footer={
        <Link to="/login" className="text-accent hover:underline">
          Back to sign in
        </Link>
      }
    >
      {submitted ? (
        <div className="space-y-4">
          <p role="status" className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2 text-ok">
            If the account is eligible, password reset instructions will be sent.
          </p>

          <p className="text-fg-muted">
            Check your inbox and spam folder. If you do not receive an email, contact your administrator.
          </p>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate aria-busy={submitting} className="space-y-4">
          <p className="text-fg-muted">Enter your account email address to request password reset instructions.</p>

          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            required
            autoFocus
            disabled={submitting}
            error={emailError}
            onChange={() => {
              setEmailError("");
              setError("");
            }}
          />

          {error && (
            <p role="alert" className="rounded-md border border-err/40 bg-err/10 px-3 py-2 text-err">
              {error}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? "Submitting request…" : "Send reset instructions"}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
