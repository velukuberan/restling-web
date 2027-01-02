import { useEffect } from "react";
import { Link, NavLink, Outlet, useMatch, useOutletContext, useParams } from "react-router";
import { initials, useAuth } from "../../auth/AuthContext";
import { getUser } from "../../backend/admin";
import { BackendError } from "../../backend/client";
import type { UserDetail } from "../../backend/users";
import { Button } from "../../components/forms/Button";
import { useAsync } from "../../hooks/useAsync";
import { errorMessage } from "../../lib/format";
import { AdminEmailPanel } from "./AdminEmailPanel";
import { AdminProfilePanel } from "./AdminProfilePanel";
import { PendingInvitationPanel } from "./PendingInvitationPanel";
import { roleLabel, UserStatusBadge } from "./userDisplay";

/** What the tabs get from this layout. */
type UserContext = {
  user: UserDetail;
  reloadUser: () => void;
  userLoading: boolean;
};

/** For the tabs: the user this page is about. */
export const useViewedUser = (): UserDetail => useOutletContext<UserContext>().user;

/** Access the viewed user and its reload controls. */
export const useViewedUserContext = (): UserContext => useOutletContext<UserContext>();

/**
 * A user's page for administrators.
 *
 * Key the layout by user ID so that changing the target
 * user cannot retain the previous user's component state.
 */
export function UserLayout() {
  const { userId = "" } = useParams();

  return <UserLayoutContent key={userId} userId={userId} />;
}

function UserLayoutContent({ userId }: { userId: string }) {
  const { data: user, error, loading, reload } = useAsync(() => getUser(userId), [userId]);

  const { syncProfileDetails } = useAuth();

  useEffect(() => {
    if (user && !loading && !error) {
      syncProfileDetails(user);
    }
  }, [user, loading, error, syncProfileDetails]);

  /**
   * Preserve previously loaded details only when refreshing
   * the same user fails because of a transient backend error.
   */
  const refreshFailed =
    Boolean(user) &&
    error instanceof BackendError &&
    (error.code === "NETWORK_ERROR" || (error.status >= 500 && error.status < 600));

  const detailsActive =
    useMatch({
      path: "/users/:userId",
      end: true,
    }) !== null;

  const tabs = [
    {
      to: `/users/${userId}`,
      label: "Details",
      end: true,
    },
    {
      to: `/users/${userId}/sessions`,
      label: "Sessions",
      end: false,
    },
  ];

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
        <Link to="/users" className="inline-block text-xs text-fg-subtle hover:text-fg">
          ‹ All users
        </Link>

        {loading && !user ? (
          <p className="text-fg-subtle">Loading user…</p>
        ) : error instanceof BackendError && error.status === 404 ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-surface p-10 text-center">
            <p className="font-medium">User not found</p>

            <p className="text-fg-subtle">It may have been removed, or the link is wrong.</p>
          </div>
        ) : !user || (error && !refreshFailed) ? (
          <p role="alert" className="text-xs text-err">
            {errorMessage(error)}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-4">
              <div className="grid size-14 shrink-0 place-items-center rounded-full bg-put text-lg font-semibold text-white">
                {initials(user.display_name)}
              </div>

              <div className="min-w-0 flex-1">
                <h1 className="flex items-center gap-2 text-lg font-semibold">
                  <span className="truncate">{user.display_name}</span>

                  <UserStatusBadge status={user.status} />
                </h1>

                <p className="truncate text-fg-subtle">
                  {user.email} · {roleLabel(user.system_role)}
                  {user.job_title && ` · ${user.job_title}`}
                </p>
              </div>
            </div>

            {refreshFailed && (
              <div className="space-y-3 rounded-md border border-line bg-surface-2 p-3">
                <p role="alert" className="text-warn">
                  Account details could not be refreshed. The displayed information may be outdated. Refresh the account
                  details before performing further account changes.
                </p>

                <Button variant="secondary" disabled={loading} onClick={reload}>
                  Refresh account details
                </Button>
              </div>
            )}

            <nav aria-label="User" className="flex gap-1 border-b border-line">
              {tabs.map(({ to, label, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className="-mb-px border-b-2 border-transparent px-3 py-2 text-fg-muted hover:text-fg aria-[current=page]:border-accent aria-[current=page]:text-fg"
                >
                  {label}
                </NavLink>
              ))}
            </nav>

            <AdminProfilePanel
              user={user}
              userLoading={loading}
              userRefreshFailed={refreshFailed}
              visible={detailsActive}
              reloadUser={reload}
              onUpdated={(updated) => {
                syncProfileDetails(updated);
                reload();
              }}
            />

            <Outlet
              context={
                {
                  user,
                  reloadUser: reload,
                  userLoading: loading,
                } satisfies UserContext
              }
            />

            {(user.status === "active" || user.status === "suspended") && (
              <AdminEmailPanel
                user={user}
                userLoading={loading}
                userRefreshFailed={refreshFailed}
                visible={detailsActive}
                reloadUser={reload}
              />
            )}

            {user.status === "pending" && (
              <PendingInvitationPanel
                user={user}
                userLoading={loading}
                userRefreshFailed={refreshFailed}
                reloadUser={reload}
                visible={detailsActive}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
