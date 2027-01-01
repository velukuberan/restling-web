import { useState } from "react";
import type { UserInvitationDetail } from "../../backend/admin";
import { Button } from "../../components/forms/Button";
import { Field } from "../../components/forms/Field";
import { formatDateTime } from "../../lib/format";

type Props = {
  invitation: UserInvitationDetail;
};

/**
 * Display the result of an invitation operation.
 *
 * Manual activation credentials are retained only in component state.
 * They are never persisted or opened automatically.
 */
export function InvitationResult({ invitation }: Props) {
  const [copyFeedback, setCopyFeedback] = useState("");

  const activationUrl = invitation.activation_url;

  const copyLink = async () => {
    if (!activationUrl) {
      return;
    }

    try {
      await navigator.clipboard.writeText(activationUrl);

      setCopyFeedback("Activation link copied.");
    } catch {
      setCopyFeedback("Unable to copy automatically. Select and copy the link manually.");
    }
  };

  return (
    <div className="space-y-4">
      {invitation.delivery === "email" ? (
        <p role="status" className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2 text-ok">
          Invitation email sent successfully.
        </p>
      ) : (
        <>
          <p role="status" className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2 text-ok">
            Activation link generated successfully.
          </p>

          {activationUrl ? (
            <div className="space-y-2">
              <Field label="Activation link" value={activationUrl} readOnly autoComplete="off" spellCheck={false} />

              <Button variant="secondary" onClick={() => void copyLink()}>
                Copy activation link
              </Button>

              {copyFeedback && (
                <p role="status" className="text-xs text-fg-muted">
                  {copyFeedback}
                </p>
              )}
            </div>
          ) : (
            <p role="alert" className="text-err">
              No activation link was returned. Reissue the invitation.
            </p>
          )}

          <p className="rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-fg-muted">
            Share this link securely with the intended recipient. It can only be used once.
          </p>
        </>
      )}

      <p className="text-xs text-fg-muted">Expires: {formatDateTime(invitation.expires_at)}</p>
    </div>
  );
}
