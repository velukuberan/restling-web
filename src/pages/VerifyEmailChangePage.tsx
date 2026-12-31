import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { discardEmailChangeToken, hasEmailChangeToken, takeEmailChangeToken } from "../auth/emailChangeLink";
import { verifyEmailChange } from "../backend/auth";
import { BackendError } from "../backend/client";
import { Button } from "../components/forms/Button";
import { AuthLayout } from "./AuthLayout";

type VerificationStatus = "ready" | "missing" | "verifying" | "success" | "failed" | "unconfirmed";

export function VerifyEmailChangePage() {
  const { status: authStatus, retry } = useAuth();

  const navigate = useNavigate();

  const [status, setStatus] = useState<VerificationStatus>(() => (hasEmailChangeToken() ? "ready" : "missing"));

  const [error, setError] = useState("");

  const verificationStarted = useRef(false);

  const onVerify = async () => {
    if (status !== "ready" || verificationStarted.current) {
      return;
    }

    verificationStarted.current = true;

    const token = takeEmailChangeToken();

    if (!token) {
      setStatus("missing");
      return;
    }

    setStatus("verifying");

    try {
      const response = await verifyEmailChange(token);

      if (response?.message !== "Email address verified successfully.") {
        setStatus("unconfirmed");
        return;
      }

      setStatus("success");
    } catch (err) {
      if (err instanceof BackendError && err.code === "INVALID_EMAIL_CHANGE_TOKEN") {
        setError("This verification link is invalid, expired, cancelled or already used.");

        setStatus("failed");
        return;
      }

      if (err instanceof BackendError && err.code === "EMAIL_ALREADY_EXISTS") {
        setError("This email address is no longer available. Please request a new email change.");

        setStatus("failed");
        return;
      }

      // The server may have completed the verification even if
      // the response was lost. Never replay automatically.
      setStatus("unconfirmed");
    } finally {
      // Revalidate whichever session is currently in the browser.
      // Do not sign out an unrelated account.
      retry();
    }
  };

  const onContinue = () => {
    discardEmailChangeToken();

    navigate(authStatus === "anonymous" ? "/login" : "/", { replace: true });
  };

  return (
    <AuthLayout title="Verify email address" subtitle="Confirm your new login email" footer={null}>
      <div className="space-y-4" aria-busy={status === "verifying"}>
        {status === "ready" && (
          <>
            <p className="text-fg-muted">
              Confirm that you want to use the new email address for signing in to your account.
            </p>

            <p className="rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-fg-muted">
              Completing verification will sign the affected account out of all active sessions.
            </p>

            <Button className="w-full" onClick={() => void onVerify()}>
              Confirm email change
            </Button>

            <Button className="w-full" variant="secondary" onClick={onContinue}>
              Cancel
            </Button>
          </>
        )}

        {status === "verifying" && (
          <Button className="w-full" disabled>
            Verifying email address…
          </Button>
        )}

        {status === "success" && (
          <p role="status" className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2 text-ok">
            Email address verified successfully. Sign in using your new email address if this was your account.
          </p>
        )}

        {status === "missing" && (
          <p role="alert" className="text-err">
            No verification credential is available. Please reopen the original link from your email.
          </p>
        )}

        {status === "failed" && (
          <p role="alert" className="text-err">
            {error}
          </p>
        )}

        {status === "unconfirmed" && (
          <p role="alert" className="rounded-md border border-line bg-surface-2 px-3 py-2 text-warn">
            We could not confirm whether your email was changed. Try signing in using your new email address. If it has
            not changed, use your previous email address.
          </p>
        )}

        {status !== "ready" && status !== "verifying" && (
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
