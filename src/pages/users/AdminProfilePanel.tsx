import { type FormEvent, useRef, useState } from "react";
import { updateUserProfile } from "../../backend/admin";
import { BackendError } from "../../backend/client";
import type { ProfileChanges, UserDetail } from "../../backend/users";
import { Button } from "../../components/forms/Button";
import { Field } from "../../components/forms/Field";
import { Section } from "../../components/Section";

type Props = {
  user: UserDetail;
  userLoading: boolean;
  userRefreshFailed: boolean;
  visible: boolean;
  reloadUser: () => void;
  onUpdated: (updated: UserDetail) => void;
};

type Feedback = {
  kind: "success" | "error" | "warning";
  message: string;
};

export function AdminProfilePanel({ user, userLoading, userRefreshFailed, visible, reloadUser, onUpdated }: Props) {
  const [displayNameDraft, setDisplayNameDraft] = useState<string | null>(null);
  const [jobTitleDraft, setJobTitleDraft] = useState<string | null>(null);

  const [displayNameError, setDisplayNameError] = useState("");
  const [jobTitleError, setJobTitleError] = useState("");

  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const requestInFlight = useRef(false);

  const displayName = displayNameDraft ?? user.display_name;
  const jobTitle = jobTitleDraft ?? user.job_title ?? "";

  const normalizedName = displayName.trim();
  const normalizedJobTitle = jobTitle.trim() || null;

  const changed = normalizedName !== user.display_name || normalizedJobTitle !== user.job_title;

  const disabled = submitting || userLoading || userRefreshFailed;

  const clearDrafts = () => {
    setDisplayNameDraft(null);
    setJobTitleDraft(null);
  };

  const clearFeedback = () => {
    setFeedback(null);
    setDisplayNameError("");
    setJobTitleError("");
  };

  const markUnconfirmed = () => {
    clearDrafts();

    setFeedback({
      kind: "warning",
      message: "We could not confirm whether the profile was updated. Review the account details before trying again.",
    });

    reloadUser();
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (disabled || requestInFlight.current || !changed) {
      return;
    }

    clearFeedback();

    if (!normalizedName) {
      setDisplayNameError("Display name is required.");
      return;
    }

    if (Array.from(normalizedName).length > 150) {
      setDisplayNameError("Display name must not exceed 150 characters.");
      return;
    }

    if (normalizedJobTitle !== null && Array.from(normalizedJobTitle).length > 100) {
      setJobTitleError("Job title must not exceed 100 characters.");
      return;
    }

    // Submit only fields that have actually changed.
    const changes: Partial<ProfileChanges> = {};

    if (normalizedName !== user.display_name) {
      changes.display_name = normalizedName;
    }

    if (normalizedJobTitle !== user.job_title) {
      changes.job_title = normalizedJobTitle;
    }

    requestInFlight.current = true;
    setSubmitting(true);

    try {
      const updated = await updateUserProfile(user.id, changes);

      if (
        !updated ||
        updated.id !== user.id ||
        typeof updated.display_name !== "string" ||
        (updated.job_title !== null && typeof updated.job_title !== "string")
      ) {
        markUnconfirmed();
        return;
      }

      clearDrafts();

      setFeedback({
        kind: "success",
        message: "User profile updated successfully.",
      });

      onUpdated(updated);
    } catch (err) {
      if (err instanceof BackendError) {
        if (err.status === 403 || err.status === 422) {
          setFeedback({
            kind: "error",
            message: err.message,
          });

          return;
        }

        if (err.status === 404) {
          setFeedback({
            kind: "error",
            message: "User account not found.",
          });

          reloadUser();
          return;
        }
      }

      // Never assume that a lost response means the update failed.
      markUnconfirmed();
    } finally {
      requestInFlight.current = false;
      setSubmitting(false);
    }
  };

  if (!visible) {
    return null;
  }

  return (
    <Section title="Personal details" description="Manage the user's display name and job title.">
      <form onSubmit={onSubmit} noValidate aria-busy={submitting} className="space-y-4">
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

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Display name"
            name="display_name"
            value={displayName}
            autoComplete="off"
            required
            disabled={disabled}
            error={displayNameError}
            onChange={(event) => {
              setDisplayNameDraft(event.target.value);
              setDisplayNameError("");
              setFeedback(null);
            }}
          />

          <Field
            label="Job title (optional)"
            name="job_title"
            value={jobTitle}
            autoComplete="off"
            disabled={disabled}
            error={jobTitleError}
            onChange={(event) => {
              setJobTitleDraft(event.target.value);
              setJobTitleError("");
              setFeedback(null);
            }}
          />
        </div>

        {userLoading && (
          <p role="status" className="text-xs text-fg-muted">
            Refreshing account details…
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            disabled={disabled || !changed}
            onClick={() => {
              clearDrafts();
              clearFeedback();
            }}
          >
            Discard changes
          </Button>

          <Button type="submit" disabled={disabled || !changed}>
            {submitting ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </Section>
  );
}
