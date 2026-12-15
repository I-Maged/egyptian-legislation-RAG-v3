import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSessionCookie } from "@/lib/auth/session";

import { signIn, signOut, signUp } from "./auth";

vi.mock("@egyptian-law/db", () => ({
  findUserByEmail: vi.fn(),
  createUser: vi.fn(),
  recordLastLogin: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  createSessionCookie: vi.fn(),
  clearSessionCookie: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(),
  enforceSignIn: vi.fn(),
  RATE_LIMIT_MESSAGE: "Too many requests — please wait a moment.",
}));

import {
  createUser,
  findUserByEmail,
  recordLastLogin,
} from "@egyptian-law/db";

import {
  enforceRateLimit,
  enforceSignIn,
  RATE_LIMIT_MESSAGE,
} from "@/lib/rate-limit";

const mockedFindUserByEmail = vi.mocked(findUserByEmail);
const mockedCreateUser = vi.mocked(createUser);
const mockedRecordLastLogin = vi.mocked(recordLastLogin);
const mockedCreateSessionCookie = vi.mocked(createSessionCookie);
const mockedEnforceRateLimit = vi.mocked(enforceRateLimit);
const mockedEnforceSignIn = vi.mocked(enforceSignIn);

function formData(entries: Record<string, string>) {
  const data = new FormData();

  for (const [key, value] of Object.entries(entries)) {
    data.append(key, value);
  }

  return data;
}

describe("signIn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedEnforceSignIn.mockResolvedValue({ ok: true });
  });

  it("throttles password guessing before looking up the user", async () => {
    mockedEnforceSignIn.mockResolvedValue({
      ok: false,
      error: RATE_LIMIT_MESSAGE,
      status: 429,
    });

    const result = await signIn(
      null,
      formData({ email: "user@example.com", password: "secret" }),
    );

    expect(result).toEqual({ error: RATE_LIMIT_MESSAGE });
    expect(mockedEnforceSignIn).toHaveBeenCalledWith("user@example.com");
    expect(mockedFindUserByEmail).not.toHaveBeenCalled();
  });

  it("rejects empty fields", async () => {
    const result = await signIn(null, formData({ email: "", password: "" }));

    expect(result).toEqual({ error: "جميع الحقول مطلوبة." });
    expect(mockedFindUserByEmail).not.toHaveBeenCalled();
  });

  it("rejects a malformed email", async () => {
    const result = await signIn(
      null,
      formData({ email: "not-an-email", password: "secret" }),
    );

    expect(result).toEqual({ error: "البريد الإلكتروني غير صالح." });
    expect(mockedFindUserByEmail).not.toHaveBeenCalled();
  });

  it("returns a generic error for an unknown email", async () => {
    mockedFindUserByEmail.mockResolvedValueOnce(null);

    const result = await signIn(
      null,
      formData({ email: "ghost@example.com", password: "secret" }),
    );

    expect(result).toEqual({
      error: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    });
  });

  it("returns a generic error for a wrong password", async () => {
    const { hashPassword } = await import("@/lib/auth/password");

    mockedFindUserByEmail.mockResolvedValueOnce({
      id: "user-1",
      email: "user@example.com",
      name: "User",
      role: "USER",
      passwordHash: await hashPassword("right-password"),
    });

    const result = await signIn(
      null,
      formData({ email: "user@example.com", password: "wrong-password" }),
    );

    expect(result).toEqual({
      error: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    });
  });

  it("creates a session and redirects on success", async () => {
    const { hashPassword } = await import("@/lib/auth/password");

    mockedFindUserByEmail.mockResolvedValueOnce({
      id: "user-1",
      email: "admin@example.com",
      name: "Admin",
      role: "ADMIN",
      passwordHash: await hashPassword("right-password"),
    });

    await expect(
      signIn(
        null,
        formData({ email: "admin@example.com", password: "right-password" }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT");

    expect(mockedRecordLastLogin).toHaveBeenCalledWith("user-1");
    expect(mockedCreateSessionCookie).toHaveBeenCalledWith("user-1", "ADMIN");
  });
});

describe("signUp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SIGNUP_ACCESS_CODE", "demo-access-code");
    mockedEnforceRateLimit.mockResolvedValue({ ok: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects when any field is missing", async () => {
    const result = await signUp(
      null,
      formData({
        name: "",
        email: "new@example.com",
        password: "secret",
        accessCode: "demo-access-code",
      }),
    );

    expect(result).toEqual({ error: "جميع الحقول مطلوبة." });
    expect(mockedCreateUser).not.toHaveBeenCalled();
  });

  it("rejects an invalid access code before creating a user", async () => {
    const result = await signUp(
      null,
      formData({
        name: "Ali",
        email: "new@example.com",
        password: "secret",
        accessCode: "wrong-code",
      }),
    );

    expect(result).toEqual({ error: "رمز الوصول غير صالح." });
    expect(mockedFindUserByEmail).not.toHaveBeenCalled();
    expect(mockedCreateUser).not.toHaveBeenCalled();
  });

  it("stops accepting sign-ups after the configured number of attempts", async () => {
    const { RATE_LIMITS } = await vi.importActual<
      typeof import("@/lib/rate-limit")
    >("@/lib/rate-limit");
    const maxAttempts = RATE_LIMITS.signUp.limit;

    mockedFindUserByEmail.mockResolvedValue(null);
    mockedCreateUser.mockResolvedValue({ id: "user-4", role: "USER" } as never);

    let calls = 0;
    mockedEnforceRateLimit.mockImplementation(async () => {
      calls += 1;

      return calls <= maxAttempts
        ? { ok: true }
        : { ok: false, error: RATE_LIMIT_MESSAGE, status: 429 };
    });

    const valid = () =>
      formData({
        name: "Ali",
        email: "new@example.com",
        password: "secret",
        accessCode: "demo-access-code",
      });

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      await expect(signUp(null, valid())).rejects.toThrow("NEXT_REDIRECT");
    }

    const result = await signUp(null, valid());

    expect(result).toEqual({ error: RATE_LIMIT_MESSAGE });
    expect(mockedEnforceRateLimit).toHaveBeenCalledWith("signUp");
    expect(mockedCreateUser).toHaveBeenCalledTimes(maxAttempts);
  });

  it("fails closed when no access code is configured", async () => {
    vi.stubEnv("SIGNUP_ACCESS_CODE", "");

    const result = await signUp(
      null,
      formData({
        name: "Ali",
        email: "new@example.com",
        password: "secret",
        accessCode: "demo-access-code",
      }),
    );

    expect(result).toEqual({ error: "رمز الوصول غير صالح." });
    expect(mockedCreateUser).not.toHaveBeenCalled();
  });

  it("cannot self-elevate by submitting an ADMIN role", async () => {
    mockedFindUserByEmail.mockResolvedValueOnce(null);
    mockedCreateUser.mockResolvedValueOnce({ id: "user-3", role: "USER" });

    await expect(
      signUp(
        null,
        formData({
          name: "Ali",
          email: "new@example.com",
          password: "secret",
          accessCode: "demo-access-code",
          role: "ADMIN",
        }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT");

    const createArgs = mockedCreateUser.mock.calls[0]![0];
    expect(createArgs.role).toBe("USER");
  });

  it("rejects an already registered email", async () => {
    mockedFindUserByEmail.mockResolvedValueOnce({ id: "existing" } as never);

    const result = await signUp(
      null,
      formData({
        name: "Ali",
        email: "taken@example.com",
        password: "secret",
        accessCode: "demo-access-code",
      }),
    );

    expect(result).toEqual({
      error: "هذا البريد الإلكتروني مستخدم بالفعل.",
    });
    expect(mockedCreateUser).not.toHaveBeenCalled();
  });

  it("creates the user with a hashed password and signs them in", async () => {
    mockedFindUserByEmail.mockResolvedValueOnce(null);
    mockedCreateUser.mockResolvedValueOnce({ id: "user-2", role: "USER" });

    await expect(
      signUp(
        null,
        formData({
          name: "Ali",
          email: "New@Example.com",
          password: "secret",
          accessCode: "demo-access-code",
        }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT");

    const createArgs = mockedCreateUser.mock.calls[0]![0];

    expect(createArgs.email).toBe("new@example.com");
    expect(createArgs.name).toBe("Ali");
    expect(createArgs.role).toBe("USER");
    expect(createArgs.passwordHash).toMatch(/^[0-9a-f]+:[0-9a-f]+$/);
    expect(createArgs.passwordHash).not.toContain("secret");
    expect(mockedCreateSessionCookie).toHaveBeenCalledWith("user-2", "USER");
  });
});

describe("signOut", () => {
  it("clears the cookie and redirects home", async () => {
    const { clearSessionCookie } = await import("@/lib/auth/session");
    const mockedClear = vi.mocked(clearSessionCookie);

    await expect(signOut()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockedClear).toHaveBeenCalled();
  });
});