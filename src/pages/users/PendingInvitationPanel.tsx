import { type FormEvent, useRef, useState } from "react";
import {
  correctPendingUserEmail,
  isInvitationDetail,
  reissueUserInvitation,
  revokeUserInvitations,
  type UserInvitationDetail,
} from "../../backend/admin";
import { BackendError } from "../../backend/client";
import type { UserDetail } from "../../backend/users";
import { Button } from "../../components/forms/Button";
import { Field } from "../../components/forms/Field";
import { Section } from "../../components/Section";
import { InvitationDeliveryField } from "./InvitationDeliveryField";
import { InvitationResult } from "./InvitationResult";

type InvitationAction = "reissue" | "correct-email" | "revoke";

type Feedback = {
  kind: "success" | "error" | "warning";
  message: string;
};

type Props = {
  user: UserDetail;
  userLoading: boolean;
  userRefreshFailed: boolean;
  reloadUser: () => void;
  visible: boolean;
};

export function PendingInvitationPanel({ user, userLoading, userRefreshFailed, reloadUser, visible }: Props) {
  const [action, setAction] = useState<InvitationAction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const [invitation, setInvitation] = useState<UserInvitationDetail | null>(null);

  const requestInFlight = useRef(false);

  const disabled = submitting || userLoading || userRefreshFailed || user.status !== "pending";

  const selectAction = (next: InvitationAction) => {
    if (disabled || requestInFlight.current) {
      return;
    }

    setFeedback(null);
    setEmailError("");
    setAction(next);
    setInvitation(null);
  };

  const cancelAction = () => {
    setAction(null);
    setEmailError("");
    setFeedback(null);
  };

  const markUnconfirmed = () => {
    setFeedback({
      kind: "warning",
      message: "We could not confirm the invitation operation. Check the account details before trying again.",
    });

    setAction(null);
    reloadUser();
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!action || disabled || requestInFlight.current) {
      return;
    }

    setEmailError("");
    setFeedback(null);

    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    const email = String(form.get("email") ?? "").trim();

    const delivery = String(form.get("invitation_delivery") ?? "");

    if (action === "correct-email") {
      const emailInput = formElement.elements.namedItem("email");

      if (!email) {
        setEmailError("Enter the corrected email address.");
        return;
      }

      if (emailInput instanceof HTMLInputElement && emailInput.validity.typeMismatch) {
        setEmailError("Enter a valid email address.");
        return;
      }

      if (email.toLowerCase() === user.email.toLowerCase()) {
        setEmailError("The email address is unchanged.");
        return;
      }
    }

    if (action !== "revoke" && delivery !== "email" && delivery !== "manual") {
      setFeedback({
        kind: "error",
        message: "Select an invitation delivery method.",
      });

      return;
    }

    requestInFlight.current = true;
    setSubmitting(true);
    setInvitation(null);

    try {
      if (action === "revoke") {
        await revokeUserInvitations(user.id);

        setFeedback({
          kind: "success",
          message: "Outstanding invitations have been revoked.",
        });
      } else {
        if (delivery !== "email" && delivery !== "manual") {
          return;
        }

        const response =
          action === "reissue"
            ? await reissueUserInvitation(user.id, delivery)
            : await correctPendingUserEmail(user.id, email, delivery);

        if (!isInvitationDetail(response?.invitation) || response.invitation.delivery !== delivery) {
          markUnconfirmed();
          return;
        }

        setInvitation(response.invitation);

        if (action === "correct-email") {
          setFeedback({
            kind: "success",
            message: "Email address corrected successfully.",
          });
        }
      }

      setAction(null);
      reloadUser();
    } catch (err) {
      if (err instanceof BackendError) {
        if (err.code === "EMAIL_ALREADY_EXISTS" || err.code === "EMAIL_UNCHANGED" || err.code === "INVALID_EMAIL") {
          setEmailError(err.message);
          return;
        }

        if (err.code === "INVITATION_UNAVAILABLE") {
          setFeedback({
            kind: "error",
            message:
              "The selected invitation delivery method is unavailable. Check the server configuration or choose another method.",
          });

          return;
        }

        if (err.code === "INVITATION_DELIVERY_FAILED") {
          setFeedback({
            kind: "warning",
            message: "Invitation delivery failed. Review the current account details before reissuing the invitation.",
          });

          setAction(null);
          reloadUser();
          return;
        }

        if (
          err.code === "INVITATION_NOT_ALLOWED" ||
          err.code === "INVITATION_REVOCATION_NOT_ALLOWED" ||
          err.code === "USER_NOT_FOUND"
        ) {
          setFeedback({
            kind: "error",
            message: err.message,
          });

          setAction(null);
          reloadUser();
          return;
        }

        if (err.status === 403 || err.status === 422) {
          setFeedback({
            kind: "error",
            message: err.message,
          });

          return;
        }
      }

      markUnconfirmed();
    } finally {
      requestInFlight.current = false;
      setSubmitting(false);
    }
  };

  if (!visible || user.status !== "pending") {
    return null;
  }

  return (
    <Section title="Account invitations" description="Manage activation invitations for this pending account.">
      <div className="space-y-4" aria-busy={submitting}>
        {feedback && (
          <p
            role={feedback.kind === "success" ? "status" : "alert"}
            className={`rounded-md border px-3 py-2 ${
              feedback.kind === "success"
                ? "border-ok/40 bg-ok/10 text-ok"
                : feedback.kind === "error"
                  ? "border-err/40 bg-err/10 text-err"
                  : "border-line bg-surface-2 text-warn"
            }`}
          >
            {feedback.message}
          </p>
        )}

        {invitation && <InvitationResult invitation={invitation} />}

        {userLoading && (
          <p role="status" className="text-xs text-fg-muted">
            Refreshing account details…
          </p>
        )}

        {!action ? (
          <div className="flex flex-wrap gap-2">
            <Button disabled={disabled} onClick={() => selectAction("reissue")}>
              Reissue invitation
            </Button>

            <Button variant="secondary" disabled={disabled} onClick={() => selectAction("correct-email")}>
              Correct email
            </Button>

            <Button variant="secondary" disabled={disabled} onClick={() => selectAction("revoke")}>
              Revoke invitations
            </Button>
          </div>
        ) : (
          <form key={action} onSubmit={onSubmit} noValidate className="space-y-4">
            {action === "reissue" && (
              <p className="text-fg-muted">
                Issuing a replacement invitation invalidates earlier outstanding activation links.
              </p>
            )}

            {action === "correct-email" && (
              <>
                <p className="text-fg-muted">Current email: {user.email}</p>

                <Field
                  label="Corrected email address"
                  name="email"
                  type="email"
                  autoComplete="off"
                  required
                  autoFocus
                  disabled={disabled}
                  error={emailError}
                  onChange={() => setEmailError("")}
                />

                <p className="text-xs text-fg-muted">
                  Correcting the email replaces outstanding invitations with a new one.
                </p>
              </>
            )}

            {action !== "revoke" && <InvitationDeliveryField disabled={disabled} />}

            {action === "revoke" && (
              <p className="rounded-md border border-line bg-surface-2 px-3 py-2 text-warn">
                Revoke all outstanding invitations for this account? The user will remain pending and will require a new
                invitation to activate their account.
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" disabled={disabled} onClick={cancelAction}>
                Cancel
              </Button>

              <Button type="submit" disabled={disabled}>
                {submitting
                  ? "Please wait…"
                  : action === "reissue"
                    ? "Reissue invitation"
                    : action === "correct-email"
                      ? "Correct email and reissue"
                      : "Confirm revocation"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Section>
  );
}
