import { type FormEvent, useRef, useState } from "react";
import { Link } from "react-router";
import { type CreateUserResponse, createUser, isInvitationDetail } from "../../backend/admin";
import { BackendError } from "../../backend/client";
import { Button } from "../../components/forms/Button";
import { Field } from "../../components/forms/Field";
import { Section } from "../../components/Section";
import { InvitationDeliveryField } from "./InvitationDeliveryField";
import { InvitationResult } from "./InvitationResult";

type FieldErrors = Partial<Record<"email" | "displayName" | "jobTitle", string>>;

type CreationOutcome =
  | { kind: "success"; result: CreateUserResponse }
  | { kind: "delivery-failed" }
  | { kind: "unconfirmed" };

export function NewUserPage() {
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<CreationOutcome | null>(null);

  const requestInFlight = useRef(false);

  const clearFieldError = (field: keyof FieldErrors) => {
    setErrors((previous) => ({
      ...previous,
      [field]: undefined,
    }));

    setError("");
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (requestInFlight.current || outcome) {
      return;
    }

    setErrors({});
    setError("");

    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    const email = String(form.get("email") ?? "").trim();

    const displayName = String(form.get("display_name") ?? "").trim();

    const jobTitle = String(form.get("job_title") ?? "").trim();

    const delivery = String(form.get("invitation_delivery") ?? "");

    const nextErrors: FieldErrors = {};

    const emailInput = formElement.elements.namedItem("email");

    if (!email) {
      nextErrors.email = "Enter the user's email address.";
    } else if (emailInput instanceof HTMLInputElement && emailInput.validity.typeMismatch) {
      nextErrors.email = "Enter a valid email address.";
    }

    if (!displayName) {
      nextErrors.displayName = "Enter the user's display name.";
    } else if (Array.from(displayName).length > 150) {
      nextErrors.displayName = "Display name must not exceed 150 characters.";
    }

    if (Array.from(jobTitle).length > 100) {
      nextErrors.jobTitle = "Job title must not exceed 100 characters.";
    }

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    if (delivery !== "email" && delivery !== "manual") {
      setError("Select an invitation delivery method.");
      return;
    }

    requestInFlight.current = true;
    setSubmitting(true);

    try {
      const response = await createUser({
        email,
        display_name: displayName,
        job_title: jobTitle || null,
        invitation_delivery: delivery,
      });

      if (
        typeof response?.data?.id !== "string" ||
        !response.data.id ||
        response.data.status !== "pending" ||
        !isInvitationDetail(response.invitation) ||
        response.invitation.delivery !== delivery
      ) {
        setOutcome({ kind: "unconfirmed" });
        return;
      }

      setOutcome({
        kind: "success",
        result: response,
      });
    } catch (err) {
      if (err instanceof BackendError) {
        if (err.code === "EMAIL_ALREADY_EXISTS") {
          setErrors({
            email: "A user with this email address already exists.",
          });
          return;
        }

        if (err.code === "INVITATION_UNAVAILABLE") {
          setError(
            "The selected invitation delivery method is unavailable. Check the server configuration or choose another method.",
          );
          return;
        }

        if (err.code === "INVITATION_DELIVERY_FAILED") {
          setOutcome({ kind: "delivery-failed" });
          return;
        }

        if (err.status === 403) {
          setError("Administrator privileges are required.");
          return;
        }

        if (err.status === 422) {
          setError("Invalid user account data. Check the supplied details.");
          return;
        }

        if (err.status === 0 || err.status >= 500) {
          setOutcome({ kind: "unconfirmed" });
          return;
        }
      }

      // Do not assume account creation failed when its
      // outcome cannot be confirmed.
      setOutcome({ kind: "unconfirmed" });
    } finally {
      requestInFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
        <Link to="/users" className="inline-block text-xs text-fg-subtle hover:text-fg">
          ‹ All users
        </Link>

        <div>
          <h1 className="text-lg font-semibold">Add new user</h1>

          <p className="text-fg-subtle">Create an account and invite the user to activate it.</p>
        </div>

        {!outcome ? (
          <Section title="User details" description="The account remains pending until activation.">
            <form onSubmit={onSubmit} noValidate aria-busy={submitting} className="space-y-4">
              <Field
                label="Email"
                type="email"
                name="email"
                autoComplete="off"
                required
                autoFocus
                disabled={submitting}
                error={errors.email}
                onChange={() => clearFieldError("email")}
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Display name"
                  name="display_name"
                  required
                  disabled={submitting}
                  error={errors.displayName}
                  onChange={() => clearFieldError("displayName")}
                />

                <Field
                  label="Job title (optional)"
                  name="job_title"
                  disabled={submitting}
                  error={errors.jobTitle}
                  onChange={() => clearFieldError("jobTitle")}
                />
              </div>

              <div className="space-y-1">
                <p className="text-xs font-medium text-fg-muted">System role</p>

                <p className="font-medium">User</p>
              </div>

              <InvitationDeliveryField disabled={submitting} />

              {error && (
                <p role="alert" className="rounded-md border border-err/40 bg-err/10 px-3 py-2 text-err">
                  {error}
                </p>
              )}

              <div className="flex justify-end">
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Creating user…" : "Create user"}
                </Button>
              </div>
            </form>
          </Section>
        ) : (
          <Section title="Account creation result">
            <div className="space-y-4">
              {outcome.kind === "success" && (
                <>
                  <p className="font-medium">User account created successfully.</p>

                  <InvitationResult invitation={outcome.result.invitation} />

                  <Link
                    to={`/users/${encodeURIComponent(outcome.result.data.id)}`}
                    className="inline-block font-medium text-accent hover:underline"
                  >
                    View user details
                  </Link>
                </>
              )}

              {outcome.kind === "delivery-failed" && (
                <p role="alert" className="rounded-md border border-line bg-surface-2 px-3 py-2 text-warn">
                  The account was created, but invitation delivery failed. Find the user in the directory and reissue
                  their invitation.
                </p>
              )}

              {outcome.kind === "unconfirmed" && (
                <p role="alert" className="rounded-md border border-line bg-surface-2 px-3 py-2 text-warn">
                  We could not confirm whether the account was created. Check the user directory before trying again.
                </p>
              )}

              <Link to="/users" className="block text-accent hover:underline">
                Back to all users
              </Link>
            </div>
          </Section>
        )}
      </div>
    </div>
  );
}
