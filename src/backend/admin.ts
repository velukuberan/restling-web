/** Administrator-only calls (users.manage). The server enforces it too: others get 403. */
import { authRequest } from "./session";
import type { Pagination, ProfileChanges, SessionStatus, SessionsPage, UserDetail } from "./users";

export type UserStatus = "pending" | "active" | "suspended";

/** Matches UserSummary: one row of GET /users. */
export type UserSummary = {
  id: string;
  email: string;
  display_name: string;
  job_title: string | null;
  status: UserStatus;
  system_role: string;
  created_at: string;
};

export type UsersPage = { data: UserSummary[]; pagination: Pagination };

/** All users, newest first (the server's default order). limit 1–100 (server default 25). */
export async function listUsers(params: { limit?: number; offset?: number } = {}): Promise<UsersPage> {
  const query = new URLSearchParams();
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.offset !== undefined) query.set("offset", String(params.offset));
  const suffix = query.size > 0 ? `?${query}` : "";
  return authRequest<UsersPage>(`/api/v1/users${suffix}`);
}

/** One user's full details. 404 if there's no such user. */
export async function getUser(userId: string): Promise<UserDetail> {
  const { data } = await authRequest<{ data: UserDetail }>(`/api/v1/users/${encodeURIComponent(userId)}`);
  return data;
}

/** One user's current and past sessions. limit 1–100 (server default 25). */
export async function listUserSessions(
  userId: string,
  params: { limit?: number; offset?: number; status?: SessionStatus } = {},
): Promise<SessionsPage> {
  const query = new URLSearchParams();
  if (params.limit !== undefined) query.set("limit", String(params.limit));
  if (params.offset !== undefined) query.set("offset", String(params.offset));
  if (params.status) query.set("status", params.status);
  const suffix = query.size > 0 ? `?${query}` : "";
  return authRequest<SessionsPage>(`/api/v1/users/${encodeURIComponent(userId)}/sessions${suffix}`);
}

/** Sign out one of a user's sessions (its history is kept). */
export async function revokeUserSession(userId: string, sessionId: string): Promise<void> {
  await authRequest<void>(`/api/v1/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });
}

/** Sign out all of a user's sessions. */
export async function revokeAllUserSessions(userId: string): Promise<void> {
  await authRequest<void>(`/api/v1/users/${encodeURIComponent(userId)}/sessions`, { method: "DELETE" });
}

/** Supported account invitation delivery methods. */
export type InvitationDelivery = "email" | "manual";

/** Matches UserInvitationDetail in the server's API. */
export type UserInvitationDetail = {
  delivery: InvitationDelivery;
  expires_at: string;
  activation_url: string | null;
};

/** Administrator request to create a pending account. */
export type CreateUserRequest = {
  email: string;
  display_name: string;
  job_title?: string | null;
  system_role?: "user";
  invitation_delivery?: InvitationDelivery;
};

/** Newly created account and its invitation result. */
export type CreateUserResponse = {
  data: UserDetail;
  invitation: UserInvitationDetail;
};

/** Result of issuing a replacement invitation. */
export type ReissueInvitationResponse = {
  invitation: UserInvitationDetail;
};

/** Create a pending account and issue its activation invitation. */
export async function createUser(payload: CreateUserRequest): Promise<CreateUserResponse> {
  return authRequest<CreateUserResponse>("/api/v1/users", {
    method: "POST",
    body: payload,
    retryOnUnauthorized: false,
  });
}

/** Replace an outstanding invitation for a pending account. */
export async function reissueUserInvitation(
  userId: string,
  delivery: InvitationDelivery,
): Promise<ReissueInvitationResponse> {
  return authRequest<ReissueInvitationResponse>(`/api/v1/users/${encodeURIComponent(userId)}/invitations`, {
    method: "POST",
    body: {
      invitation_delivery: delivery,
    },
    retryOnUnauthorized: false,
  });
}

/** Correct a pending account's email and issue a replacement invitation. */
export async function correctPendingUserEmail(
  userId: string,
  email: string,
  delivery: InvitationDelivery,
): Promise<ReissueInvitationResponse> {
  return authRequest<ReissueInvitationResponse>(
    `/api/v1/users/${encodeURIComponent(userId)}/invitations/correct-email`,
    {
      method: "POST",
      body: {
        email,
        invitation_delivery: delivery,
      },
      retryOnUnauthorized: false,
    },
  );
}

/** Revoke outstanding activation invitations for a pending account. */
export async function revokeUserInvitations(userId: string): Promise<void> {
  await authRequest<void>(`/api/v1/users/${encodeURIComponent(userId)}/invitations`, {
    method: "DELETE",
    retryOnUnauthorized: false,
  });
}

/** Validate an invitation result before presenting it to the administrator. */
export function isInvitationDetail(value: unknown): value is UserInvitationDetail {
  if (
    typeof value !== "object" ||
    value === null ||
    !("delivery" in value) ||
    !("expires_at" in value) ||
    !("activation_url" in value)
  ) {
    return false;
  }

  if (typeof value.expires_at !== "string" || !Number.isFinite(Date.parse(value.expires_at))) {
    return false;
  }

  if (value.delivery === "email") {
    return value.activation_url === null;
  }

  if (value.delivery === "manual") {
    return typeof value.activation_url === "string" && value.activation_url.trim().length > 0;
  }

  return false;
}

/** Update a user's permitted profile fields as an administrator. */
export async function updateUserProfile(userId: string, changes: Partial<ProfileChanges>): Promise<UserDetail> {
  const { data } = await authRequest<{ data: UserDetail }>(`/api/v1/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: changes,
    retryOnUnauthorized: false,
  });

  return data;
}

/** Immediately change a user's login email as an administrator. */
export async function changeUserEmail(userId: string, email: string, currentPassword: string): Promise<UserDetail> {
  const { data } = await authRequest<{ data: UserDetail }>(`/api/v1/users/${encodeURIComponent(userId)}/email`, {
    method: "PATCH",
    body: {
      email,
      current_password: currentPassword,
    },
    retryOnUnauthorized: false,
  });

  return data;
}
