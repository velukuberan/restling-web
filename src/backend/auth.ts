import { BackendError, request } from "./client";

/** Matches LoginTokenData (returned by both /auth/login and /auth/refresh). */
export type LoginTokenData = {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  refresh_expires_at: string;
  session_id: string;
};

export type SessionRecoveryCredential = {
  token: string;
  expires_in: number;
};

export type SessionRecoverySession = {
  session_id: string;
  created_at: string;
  expires_at: string;
  last_used_at: string | null;
  login_ip: string | null;
  last_seen_ip: string | null;
  machine_name: string | null;
  is_current: boolean;
};

export function getSessionRecoveryCredential(error: unknown): SessionRecoveryCredential | null {
  if (!(error instanceof BackendError) || error.status !== 409 || error.code !== "SESSION_LIMIT_REACHED") {
    return null;
  }

  const payload = error.payload;

  if (typeof payload !== "object" || payload === null || !("recovery" in payload)) {
    return null;
  }

  const recovery = payload.recovery;

  if (typeof recovery !== "object" || recovery === null || !("token" in recovery) || !("expires_in" in recovery)) {
    return null;
  }

  if (
    typeof recovery.token !== "string" ||
    recovery.token.length === 0 ||
    typeof recovery.expires_in !== "number" ||
    !Number.isFinite(recovery.expires_in) ||
    recovery.expires_in <= 0
  ) {
    return null;
  }

  return {
    token: recovery.token,
    expires_in: recovery.expires_in,
  };
}

export async function login(email: string, password: string): Promise<LoginTokenData> {
  const { data } = await request<{ data: LoginTokenData }>("/api/v1/auth/login", {
    method: "POST",
    body: { email, password },
  });
  return data;
}

/** Rotates the refresh token: the one passed in stops working once this succeeds. */
export async function refresh(refreshToken: string): Promise<LoginTokenData> {
  const { data } = await request<{ data: LoginTokenData }>("/api/v1/auth/refresh", {
    method: "POST",
    body: { refresh_token: refreshToken },
  });
  return data;
}

export async function logout(accessToken: string): Promise<void> {
  await request<void>("/api/v1/auth/logout", { method: "POST", token: accessToken });
}

export async function listRecoverySessions(recoveryToken: string): Promise<SessionRecoverySession[]> {
  const { data } = await request<{
    data: SessionRecoverySession[];
  }>("/api/v1/auth/session-recovery/sessions", {
    token: recoveryToken,
  });

  return data;
}

export async function completeSessionRecovery(recoveryToken: string, sessionId: string): Promise<LoginTokenData> {
  const { data } = await request<{ data: LoginTokenData }>("/api/v1/auth/session-recovery/complete", {
    method: "POST",
    token: recoveryToken,
    body: {
      revoke_session_id: sessionId,
    },
  });

  return data;
}

/** Change a password using the authenticated access credential. */
export async function changePassword(accessToken: string, currentPassword: string, newPassword: string): Promise<void> {
  await request<void>("/api/v1/users/me/change-password", {
    method: "POST",
    token: accessToken,
    body: {
      current_password: currentPassword,
      new_password: newPassword,
    },
  });
}

/** Confirm an email change using its one-time verification credential. */
export async function verifyEmailChange(token: string): Promise<{ message: string }> {
  return request<{ message: string }>("/api/v1/auth/verify-email-change", {
    method: "POST",
    body: {
      token,
    },
  });
}

/** Generic acknowledgement of a public password-recovery request. */
export type PasswordRecoveryResponse = {
  message: string;
};

/** Request password-reset instructions without revealing account eligibility. */
export async function requestPasswordRecovery(email: string): Promise<PasswordRecoveryResponse> {
  return request<PasswordRecoveryResponse>("/api/v1/auth/forgot-password", {
    method: "POST",
    body: {
      email,
    },
  });
}

/** Complete password recovery using a one-time reset credential. */
export async function resetPassword(token: string, newPassword: string): Promise<PasswordRecoveryResponse> {
  return request<PasswordRecoveryResponse>("/api/v1/auth/reset-password", {
    method: "POST",
    body: {
      token,
      new_password: newPassword,
    },
  });
}

/** Matches ActivateUserResponse in the server's API. */
export type ActivateAccountResponse = {
  message: string;
};

/** Activate a pending account using a one-time credential. */
export async function activateAccount(token: string, password: string): Promise<ActivateAccountResponse> {
  return request<ActivateAccountResponse>("/api/v1/auth/activate", {
    method: "POST",
    body: {
      token,
      password,
    },
  });
}
