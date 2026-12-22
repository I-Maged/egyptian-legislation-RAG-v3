import { cookies } from "next/headers";

import {
  createSession,
  deleteSessionByTokenHash,
  findSessionByTokenHash,
  findUserById,
  touchSession,
} from "@egyptian-law/db";

import {
  createSessionToken,
  decodeSessionToken,
  hashSessionToken,
  SESSION_TTL_SECONDS,
} from "./session-token";
import type { SessionUser, UserRoleName } from "./types";

export const SESSION_COOKIE_NAME = "law_session";

/**
 * Create the server-side session row first, then hand the raw token to the
 * browser. Only the hash is stored; deleting the row ends the session even
 * while the cookie is still present.
 */
export async function createSessionCookie(
  userId: string,
  role: UserRoleName,
): Promise<void> {
  const token = createSessionToken(userId, role);

  await createSession({
    userId,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + SESSION_TTL_SECONDS * 1000),
  });

  const store = await cookies();

  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

/** Revoke the row behind the cookie as well as clearing the cookie itself. */
export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;

  if (token) {
    await deleteSessionByTokenHash(hashSessionToken(token));
  }

  store.delete(SESSION_COOKIE_NAME);
}

/**
 * Verify the signed token and the server-side session row together. An
 * expired or deleted row is rejected, and a valid row's lastUsedAt is updated.
 */
export async function getSessionPayload() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;

  if (!token) {
    return null;
  }

  const payload = decodeSessionToken(token);

  if (!payload) {
    return null;
  }

  const session = await findSessionByTokenHash(hashSessionToken(token));

  if (!session || session.expiresAt.getTime() <= Date.now()) {
    return null;
  }

  await touchSession(session.id);

  return {
    userId: session.userId,
    role: session.user.role,
    exp: payload.exp,
  };
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await getSessionPayload();

  if (!session) {
    return null;
  }

  const user = await findUserById(session.userId);

  return user ?? null;
}
