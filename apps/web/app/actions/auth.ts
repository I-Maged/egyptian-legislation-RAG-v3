"use server";

import { createHash, timingSafeEqual } from "node:crypto";

import { redirect } from "next/navigation";

import { createUser, findUserByEmail, recordLastLogin } from "@egyptian-law/db";

import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { clearSessionCookie, createSessionCookie } from "@/lib/auth/session";
import { enforceRateLimit, enforceSignIn } from "@/lib/rate-limit";

export type AuthState = {
  error: string;
} | null;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MANDATORY_FIELDS_ERROR = "جميع الحقول مطلوبة.";
const ACCESS_CODE_ERROR = "رمز الوصول غير صالح.";

/**
 * Sign-up is a curated walkthrough, not an open registration. The code is
 * checked on the server only; no email verification or password reset exists.
 * Fails closed when SIGNUP_ACCESS_CODE is not configured.
 */
function hasValidAccessCode(accessCode: string): boolean {
  const expected = process.env.SIGNUP_ACCESS_CODE;

  if (!expected) {
    return false;
  }

  return timingSafeEqual(
    createHash("sha256").update(accessCode).digest(),
    createHash("sha256").update(expected).digest(),
  );
}

function normalizeEmail(formData: FormData): string {
  return String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
}

export async function signIn(
  _prevState: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = normalizeEmail(formData);
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: MANDATORY_FIELDS_ERROR };
  }

  if (!EMAIL_PATTERN.test(email)) {
    return { error: "البريد الإلكتروني غير صالح." };
  }

  const limited = await enforceSignIn(email);

  if (!limited.ok) {
    return { error: limited.error };
  }

  const user = await findUserByEmail(email);

  if (
    !user?.passwordHash ||
    !(await verifyPassword(password, user.passwordHash))
  ) {
    return { error: "البريد الإلكتروني أو كلمة المرور غير صحيحة." };
  }

  await recordLastLogin(user.id);

  await createSessionCookie(user.id, user.role);

  redirect("/");
}

export async function signUp(
  _prevState: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = normalizeEmail(formData);
  const password = String(formData.get("password") ?? "");
  const accessCode = String(formData.get("accessCode") ?? "").trim();

  if (!name || !email || !password || !accessCode) {
    return { error: MANDATORY_FIELDS_ERROR };
  }

  if (!EMAIL_PATTERN.test(email)) {
    return { error: "البريد الإلكتروني غير صالح." };
  }

  // Count every code guess before the access code is checked: this is the
  // unauthenticated endpoint with a guessable shared secret.
  const limited = await enforceRateLimit("signUp");

  if (!limited.ok) {
    return { error: limited.error };
  }

  if (!hasValidAccessCode(accessCode)) {
    return { error: ACCESS_CODE_ERROR };
  }

  const existing = await findUserByEmail(email);

  if (existing) {
    return { error: "هذا البريد الإلكتروني مستخدم بالفعل." };
  }

  const user = await createUser({
    email,
    passwordHash: await hashPassword(password),
    name,
    role: "USER",
  });

  await createSessionCookie(user.id, user.role);

  redirect("/");
}

export async function signOut(): Promise<void> {
  await clearSessionCookie();

  redirect("/");
}
