import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { getSessionRecoveryCredential } from "../backend/auth";
import { BackendError } from "../backend/client";
import { Button } from "../components/forms/Button";
import { Field } from "../components/forms/Field";
import { AuthLayout } from "./AuthLayout";
import { SessionRecoveryPanel } from "./SessionRecoveryPanel";

type RecoveryState = {
  token: string;
  expiresAt: number;
};

export function LoginPage() {
  const { signIn, endReason } = useAuth();

  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [recovery, setRecovery] = useState<RecoveryState | null>(null);

  const [passwordResetRequired, setPasswordResetRequired] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (submitting) return;

    setPasswordResetRequired(false);

    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));

    if (!email || !password) {
      setError("Enter your email and password.");
      return;
    }

    setError("");
    setSubmitting(true);

    try {
      // On success GuestOnly redirects the user into the application.
      await signIn(email, password);
    } catch (err) {
      const credential = getSessionRecoveryCredential(err);

      if (credential) {
        setRecovery({
          token: credential.token,
          expiresAt: Date.now() + credential.expires_in * 1000,
        });

        return;
      }

      if (err instanceof BackendError && err.status === 403 && err.code === "PASSWORD_RESET_REQUIRED") {
        setPasswordResetRequired(true);
        return;
      }

      setError(err instanceof BackendError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const cancelRecovery = () => {
    setRecovery(null);
    setError("");
  };

  if (recovery) {
    return (
      <AuthLayout title="Session limit reached" subtitle="Recover your account session" footer={null}>
        <SessionRecoveryPanel recoveryToken={recovery.token} expiresAt={recovery.expiresAt} onCancel={cancelRecovery} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Sign in to API Console"
      subtitle="Welcome back"
      footer={
        <>
          No account?{" "}
          <Link to="/register" className="text-accent hover:underline">
            Create one
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          autoFocus
          onChange={() => setPasswordResetRequired(false)}
        />

        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          placeholder="••••••••"
          onChange={() => setPasswordResetRequired(false)}
        />

        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-xs text-accent hover:underline">
            Forgot password?
          </Link>
        </div>

        {passwordResetRequired && (
          <div role="alert" className="space-y-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-warn">
            <p>You must reset your password before signing in.</p>

            <p>Request password reset instructions or contact your administrator.</p>

            <Link to="/forgot-password" className="font-medium text-accent hover:underline">
              Reset your password
            </Link>
          </div>
        )}

        {!error && !passwordResetRequired && endReason === "expired" && (
          <p role="status" className="text-xs text-warn">
            Your session has expired. Please sign in again.
          </p>
        )}

        {!error && !passwordResetRequired && endReason === "password-changed" && (
          <p role="status" className="rounded-md border border-ok/40 bg-ok/10 px-3 py-2 text-ok">
            Your password has been changed successfully. Please sign in using your new password.
          </p>
        )}

        {!error && !passwordResetRequired && endReason === "password-change-unconfirmed" && (
          <p role="status" className="rounded-md border border-line bg-surface-2 px-3 py-2 text-warn">
            We could not confirm whether your password was changed. Try signing in with your new password. If it was not
            changed, use your previous password.
          </p>
        )}

        {error && (
          <p role="alert" className="text-xs text-err">
            {error}
          </p>
        )}

        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}
