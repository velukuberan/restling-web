import { type FormEvent, useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { listRecoverySessions, type SessionRecoverySession } from "../backend/auth";
import { Button } from "../components/forms/Button";
import { errorMessage, formatDateTime } from "../lib/format";

type Props = {
  recoveryToken: string;
  expiresAt: number;
  onCancel: () => void;
};

export function SessionRecoveryPanel({ recoveryToken, expiresAt, onCancel }: Props) {
  const { recoverSession } = useAuth();

  const [sessions, setSessions] = useState<SessionRecoverySession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [expired, setExpired] = useState(false);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");

  const recoveryInProgress = useRef(false);

  useEffect(() => {
    let cancelled = false;

    if (Date.now() >= expiresAt) {
      setExpired(true);
      setLoading(false);
      return;
    }

    const timer = setTimeout(() => {
      setExpired(true);
    }, expiresAt - Date.now());

    listRecoverySessions(recoveryToken)
      .then((data) => {
        if (!cancelled) {
          setSessions(data);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(errorMessage(err));
          setFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [recoveryToken, expiresAt]);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (recoveryInProgress.current || failed || !selectedSessionId) {
      return;
    }

    if (Date.now() >= expiresAt) {
      setExpired(true);
      return;
    }

    recoveryInProgress.current = true;
    setSubmitting(true);
    setError("");

    try {
      await recoverSession(recoveryToken, selectedSessionId);
    } catch (err) {
      setError(errorMessage(err));
      setFailed(true);
    } finally {
      recoveryInProgress.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <p className="text-fg-subtle">
        You have reached the maximum number of active sessions. Select an existing session to sign out and continue
        signing in.
      </p>

      {loading && !expired && <p role="status">Loading active sessions...</p>}

      {expired && !submitting && (
        <p role="alert" className="text-xs text-err">
          Your recovery credential has expired. Please sign in again.
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-err">
          {error}
        </p>
      )}

      {!loading && !failed && !expired && (
        <fieldset disabled={submitting} className="space-y-2">
          <legend className="mb-2 w-full">
            <span className="flex items-center justify-between">
              <span className="font-medium">Active sessions ({sessions.length})</span>
              <span className="text-xs text-fg-subtle">Newest first</span>
            </span>
          </legend>

          {sessions.length === 0 && <p className="text-fg-subtle">No active sessions found. Please sign in again.</p>}

          {sessions.map((session, index) => (
            <label
              key={session.session_id}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 hover:border-accent"
            >
              <input
                type="radio"
                name="recovery_session"
                value={session.session_id}
                checked={selectedSessionId === session.session_id}
                onChange={() => setSelectedSessionId(session.session_id)}
                className="mt-1 accent-accent"
              />

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{session.machine_name?.trim() || "Unknown device"}</p>

                  {sessions.length > 1 && index === 0 && (
                    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                      Newest
                    </span>
                  )}

                  {sessions.length > 1 && index === sessions.length - 1 && (
                    <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-medium text-fg-subtle">
                      Oldest
                    </span>
                  )}
                </div>

                <p className="text-xs text-fg-subtle">Signed in: {formatDateTime(session.created_at)}</p>

                <p className="text-xs text-fg-subtle">
                  Last active: {session.last_used_at ? formatDateTime(session.last_used_at) : "Unavailable"}
                </p>

                <p className="text-xs text-fg-subtle">
                  IP address: {session.last_seen_ip ?? session.login_ip ?? "Unavailable"}
                </p>
              </div>
            </label>
          ))}
        </fieldset>
      )}

      <div className="space-y-2">
        {!failed && !expired && (
          <Button type="submit" className="w-full" disabled={loading || submitting || !selectedSessionId}>
            {submitting ? "Recovering session..." : "Sign out selected session and continue"}
          </Button>
        )}

        <Button variant="secondary" className="w-full" disabled={submitting} onClick={onCancel}>
          {failed || expired ? "Back to sign in" : "Cancel"}
        </Button>
      </div>
    </form>
  );
}
