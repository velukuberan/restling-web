import { type FormEvent, useRef, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { changeUserEmail } from "../../backend/admin";
import { BackendError } from "../../backend/client";
import { clearRevokedSession, getTokens } from "../../backend/session";
import type { UserDetail } from "../../backend/users";
import { Button } from "../../components/forms/Button";
import { Field } from "../../components/forms/Field";
import { Section } from "../../components/Section";

type Props = {
  user: UserDetail;
  userLoading: boolean;
  userRefreshFailed: boolean;
  visible: boolean;
  reloadUser: () => void;
};

type Feedback = {
  kind: "success" | "error" | "warning";
  message: string;
};

/**
 * Change an active or suspended account's login email
 * using the acting administrator's current password.
 */
export function AdminEmailPanel({ user, userLoading, userRefreshFailed, visible, reloadUser }: Props) {
  const { user: administrator } = useAuth();

  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const inFlight = useRef(false);

  const changingOwnEmail = administrator?.id === user.id;

  const disabled = submitting || userLoading || userRefreshFailed;

  const resetFeedback = () => {
    setEmailError("");
    setPasswordError("");
    setFeedback(null);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (disabled || inFlight.current) {
      return;
    }

    resetFeedback();

    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    const requestedEmail = email.trim();
    const currentPassword = String(form.get("current_password") ?? "");

    if (!requestedEmail) {
      setEmailError("Enter the new email address.");
      return;
    }

    const emailInput = formElement.elements.namedItem("email");

    if (emailInput instanceof HTMLInputElement && emailInput.validity.typeMismatch) {
      setEmailError("Enter a valid email address.");
      return;
    }

    if (requestedEmail === user.email) {
      setEmailError("The new email address must be different.");
      return;
    }

    if (!currentPassword) {
      setPasswordError("Enter your administrator password.");
      return;
    }

    const sessionId = getTokens()?.sessionId;

    if (!sessionId) {
      setFeedback({
        kind: "error",
        message: "Your session is no longer available. Please sign in again.",
      });

      return;
    }

    // Never retain the administrator's password while
    // the network operation is in progress.
    const passwordInput = formElement.elements.namedItem("current_password");

    if (passwordInput instanceof HTMLInputElement) {
      passwordInput.value = "";
    }

    inFlight.current = true;
    setSubmitting(true);

    try {
      const updated = await changeUserEmail(user.id, requestedEmail, currentPassword);

      if (!updated || updated.id !== user.id || typeof updated.email !== "string" || !updated.email.trim()) {
        throw new Error("Unexpected email-change response.");
      }

      setEmail("");

      // The server may return an unchanged account when
      // both addresses normalize to the same identity.
      if (updated.email === user.email) {
        setFeedback({
          kind: "success",
          message: "The email address is unchanged.",
        });

        reloadUser();
        return;
      }

      if (changingOwnEmail) {
        // The server has revoked the administrator's
        // original session along with their other sessions.
        await clearRevokedSession(sessionId);

        return;
      }

      setFeedback({
        kind: "success",
        message:
          "The account's email address has been confirmed. Sessions are revoked only when the login email changes.",
      });

      reloadUser();
    } catch (error) {
      if (error instanceof BackendError) {
        if (error.code === "INVALID_CURRENT_PASSWORD") {
          setPasswordError(error.message);
          return;
        }

        if (error.code === "INVALID_EMAIL" || error.code === "EMAIL_ALREADY_EXISTS") {
          setEmailError(error.message);
          return;
        }

        if (error.status >= 400 && error.status < 500) {
          setFeedback({
            kind: "error",
            message: error.message,
          });

          if (error.status === 404 || error.code === "EMAIL_CHANGE_NOT_ALLOWED") {
            reloadUser();
          }

          return;
        }
      }

      // The server may have committed the change before
      // the network connection or response was lost.
      // Never automatically repeat the mutation.
      setEmail("");

      setFeedback({
        kind: "warning",
        message:
          "We could not confirm whether the email address was changed. Refresh the account details before trying again.",
      });

      reloadUser();
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  if (!visible) {
    return null;
  }

  return (
    <Section title="Change email address" description="Change the login email address for this account.">
      <form onSubmit={onSubmit} noValidate aria-busy={submitting} className="space-y-4">
        {feedback?.kind === "success" && (
          <p role="status" className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2 text-ok">
            {feedback.message}
          </p>
        )}

        {feedback?.kind === "error" && (
          <p role="alert" className="rounded-md border border-err/40 bg-err/10 px-3 py-2 text-err">
            {feedback.message}
          </p>
        )}

        {feedback?.kind === "warning" && (
          <p role="alert" className="rounded-md border border-line bg-surface-2 px-3 py-2 text-warn">
            {feedback.message}
          </p>
        )}

        <Field label="Current email address" value={user.email} readOnly />

        <Field
          label="New email address"
          name="email"
          type="email"
          value={email}
          autoComplete="off"
          required
          disabled={disabled}
          error={emailError}
          onChange={(event) => {
            setEmail(event.target.value);
            resetFeedback();
          }}
        />

        <Field
          label="Your administrator password"
          name="current_password"
          type="password"
          autoComplete="current-password"
          required
          disabled={disabled}
          error={passwordError}
          onChange={resetFeedback}
        />

        <div className="space-y-2 rounded-md border border-line bg-surface-2 px-3 py-3 text-xs text-fg-muted">
          <p className="font-medium text-warn">This change takes effect immediately.</p>

          <p>
            No verification email will be sent. All active sessions and outstanding password recovery and email-change
            credentials belonging to this account will be revoked.
          </p>

          {changingOwnEmail && (
            <p className="font-medium text-warn">
              You are changing your own email address. You will be signed out and must sign in using your new email
              address.
            </p>
          )}
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={disabled}>
            {submitting ? "Changing email address…" : "Change email address"}
          </Button>
        </div>
      </form>
    </Section>
  );
}
