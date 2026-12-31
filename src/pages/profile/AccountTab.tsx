import { type FormEvent, useState } from "react";
import { type User, useAuth } from "../../auth/AuthContext";
import { Button } from "../../components/forms/Button";
import { Field } from "../../components/forms/Field";
import { Section } from "../../components/Section";
import { errorMessage } from "../../lib/format";
import { ChangeEmailPanel } from "./ChangeEmailPanel";
import { ChangePasswordPanel } from "./ChangePasswordPanel";

function PersonalDetails({ user }: { user: User }) {
  const { updateProfile, pendingProfileChanges } = useAuth();

  // Null represents an unmodified field that follows the current user profile.
  const [displayNameDraft, setDisplayNameDraft] = useState<string | null>(null);
  const [jobTitleDraft, setJobTitleDraft] = useState<string | null>(null);

  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");

  const [displayNameError, setDisplayNameError] = useState("");
  const [jobTitleError, setJobTitleError] = useState("");

  const saving = pendingProfileChanges !== null;

  const displayName = pendingProfileChanges
    ? pendingProfileChanges.display_name
    : (displayNameDraft ?? user.display_name);

  const jobTitle = pendingProfileChanges
    ? (pendingProfileChanges.job_title ?? "")
    : (jobTitleDraft ?? user.job_title ?? "");

  const onSaveDetails = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (saving) return;

    setSaved("");
    setError("");
    setDisplayNameError("");
    setJobTitleError("");

    const normalizedName = displayName.trim();
    const normalizedJobTitle = jobTitle.trim();

    if (!normalizedName) {
      setDisplayNameError("Display name is required.");
      return;
    }

    if (Array.from(normalizedName).length > 150) {
      setDisplayNameError("Display name must not exceed 150 characters.");
      return;
    }

    if (Array.from(normalizedJobTitle).length > 100) {
      setJobTitleError("Job title must not exceed 100 characters.");
      return;
    }

    try {
      await updateProfile({
        display_name: normalizedName,
        job_title: normalizedJobTitle || null,
      });

      // Discard local drafts and follow the confirmed server profile.
      setDisplayNameDraft(null);
      setJobTitleDraft(null);

      setSaved("Details saved successfully.");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Section title="Personal details" description="Manage your display name and job title.">
      <form onSubmit={onSaveDetails} noValidate className="space-y-4" aria-busy={saving}>
        {saved && (
          <p role="status" className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2 text-ok">
            {saved}
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-md border border-err/40 bg-err/10 px-3 py-2 text-err">
            {error}
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Display name"
            name="display_name"
            value={displayName}
            autoComplete="name"
            required
            disabled={saving}
            error={displayNameError}
            onChange={(event) => {
              setDisplayNameDraft(event.target.value);
              setDisplayNameError("");
              setSaved("");
              setError("");
            }}
          />

          <Field
            label="Job title"
            name="job_title"
            value={jobTitle}
            autoComplete="organization-title"
            disabled={saving}
            error={jobTitleError}
            onChange={(event) => {
              setJobTitleDraft(event.target.value);
              setJobTitleError("");
              setSaved("");
              setError("");
            }}
          />

          <Field label="Email" name="email" type="email" value={user.email} readOnly className="sm:col-span-2" />
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

export function AccountTab() {
  const { user } = useAuth();

  if (!user) return null;

  return (
    <div className="space-y-5">
      <PersonalDetails key={user.id} user={user} />

      <ChangeEmailPanel key={user.id} />

      <ChangePasswordPanel key={user.id} />
    </div>
  );
}
