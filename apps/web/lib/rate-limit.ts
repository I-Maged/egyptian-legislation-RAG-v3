import "server-only";

import { createHash } from "node:crypto";
import { isIP } from "node:net";

import { headers } from "next/headers";

import { consume } from "@egyptian-law/db";

/** Shared client-facing message for every throttled action. */
export const RATE_LIMIT_MESSAGE = "Too many requests — please wait a moment.";

/**
 * Distinct from a throttle: the deployment cannot identify the caller, so no
 * limiter decision is possible. Making this loud is deliberate — a missing IP
 * source must be obvious from the first request, not silently unprotected.
 */
export const RATE_LIMIT_CONFIG_ERROR =
  "Service unavailable: rate limiting is misconfigured (no trusted client IP source).";

export type RateLimitScope =
  | "signUp"
  | "signIn"
  | "signInIp"
  | "chatUser"
  | "chatIp"
  | "conversationRead";

export const RATE_LIMITS: Record<
  RateLimitScope,
  { limit: number; windowMs: number }
> = {
  // Sign-up is the only unauthenticated endpoint that accepts a guessable
  // shared code, so it gets the tightest budget.
  signUp: { limit: 5, windowMs: 60 * 60_000 },
  // Per IP + email: stops brute-forcing one account.
  signIn: { limit: 10, windowMs: 60 * 60_000 },
  // Per IP alone: stops one host spraying many accounts.
  signInIp: { limit: 50, windowMs: 60 * 60_000 },
  chatUser: { limit: 20, windowMs: 60 * 60_000 },
  chatIp: { limit: 5, windowMs: 60 * 60_000 },
  // Page loads fetch a list and a detail (about two reads); recovery can burst
  // a handful more. A 300/hour budget allows ~150 page-load pairs while still
  // bounding automated conversation scraping.
  conversationRead: { limit: 300, windowMs: 60 * 60_000 },
};

const USER_SCOPES: ReadonlySet<RateLimitScope> = new Set([
  "chatUser",
  "conversationRead",
]);

export type RateLimitResult =
  | { ok: true }
  | { ok: false; error: string; status: 429 | 503 };

/**
 * Strip an optional port / IPv6 brackets, then require a real IP address.
 * Returning the address without its port keeps the hashed key stable when the
 * same client connects through a different ephemeral port.
 */
function normalizeIpValue(raw: string | null): string | null {
  if (!raw) return null;

  const values = raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const value = values[values.length - 1];

  if (!value || value.length > 45) return null;

  let candidate = value;

  if (value.startsWith("[")) {
    const end = value.indexOf("]");

    if (end === -1) return null;

    candidate = value.slice(1, end);
    const remainder = value.slice(end + 1);

    if (remainder && !/^:\d{1,5}$/.test(remainder)) return null;
  } else if (isIP(value) === 0) {
    // Only strip a trailing port from a non-IP value: colons in an unbracketed
    // IPv6 address are part of the address, not a port separator.
    candidate = value.replace(/:\d{1,5}$/, "");
  }

  if (!candidate || candidate.length > 45 || isIP(candidate) === 0) {
    return null;
  }

  return candidate;
}

/**
 * Resolve the client IP from a source the caller cannot set.
 *
 * `x-vercel-forwarded-for` is only trustworthy when this process is actually
 * running on Vercel (`VERCEL=1` is set by the platform): Vercel sets that
 * header itself and overwrites `x-forwarded-for` to stop spoofing. Self-hosted
 * callers can set that header themselves, so it is ignored entirely there.
 *
 * Self-hosted deployments can opt into their own trusted reverse proxy with
 * `TRUST_PROXY_HEADERS=true`; only then is the last `x-forwarded-for` value
 * used. Without either source there is no trustworthy IP — callers of IP-scoped
 * limits are rejected in production rather than guessing freely.
 */
export function getClientIp(requestHeaders: Headers): string | null {
  if (process.env.VERCEL === "1") {
    const vercelIp = normalizeIpValue(
      requestHeaders.get("x-vercel-forwarded-for"),
    );

    if (vercelIp) {
      return vercelIp;
    }
  }

  if (process.env.TRUST_PROXY_HEADERS !== "true") {
    return null;
  }

  return normalizeIpValue(requestHeaders.get("x-forwarded-for"));
}

/** One-way, non-reversible id for the database key — no raw IP or user id. */
function scopeKey(scope: RateLimitScope, identity: string): string {
  const hash = createHash("sha256").update(identity).digest("hex").slice(0, 24);

  return `${scope}:${hash}`;
}

type IdentityResult =
  | { identity: string }
  | { result: RateLimitResult };

async function ipIdentity(scope: RateLimitScope): Promise<IdentityResult> {
  const ip = getClientIp(await headers());

  if (ip) {
    return { identity: `ip:${ip}` };
  }

  if (process.env.NODE_ENV !== "production") {
    // Dev/test have no platform proxy; a single bucket keeps the limits
    // exerciseable locally. Production deliberately does not get this path.
    return { identity: "ip:local" };
  }

  console.error("rate limit: no trusted IP source", { scope });

  return {
    result: {
      ok: false,
      error: RATE_LIMIT_CONFIG_ERROR,
      status: 503,
    },
  };
}

async function checkKey(
  scope: RateLimitScope,
  identity: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const key = scopeKey(scope, identity);

  try {
    const allowed = await consume(key, limit, windowMs);

    if (allowed) {
      return { ok: true };
    }

    console.warn("rate limit: request rejected", { scope });

    return { ok: false, error: RATE_LIMIT_MESSAGE, status: 429 };
  } catch (error) {
    console.error("rate limit: check failed (failing closed)", { scope, error });

    return { ok: false, error: RATE_LIMIT_MESSAGE, status: 429 };
  }
}

/**
 * Enforce the budget for `scope`. User-scoped limits pass `userId`; IP-scoped
 * limits read the request headers themselves.
 *
 * Fails closed: a limiter outage or a missing production IP source denies the
 * request. Both are logged with the scope name and nothing that identifies the
 * caller or reveals how close they are to the limit.
 */
export async function enforceRateLimit(
  scope: RateLimitScope,
  userId?: string,
): Promise<RateLimitResult> {
  let identity: string;

  if (USER_SCOPES.has(scope)) {
    if (!userId) {
      throw new Error(`${scope} requires a user id`);
    }

    identity = `user:${userId}`;
  } else {
    const resolved = await ipIdentity(scope);

    if ("result" in resolved) {
      return resolved.result;
    }

    identity = resolved.identity;
  }

  const { limit, windowMs } = RATE_LIMITS[scope];

  return checkKey(scope, identity, limit, windowMs);
}

/**
 * Sign-in has two budgets: a tight per-IP+email counter (one account) and a
 * looser per-IP ceiling (one host spraying many accounts). The email is
 * normalised exactly like the credential lookup and only ever enters a hash.
 */
export async function enforceSignIn(email: string): Promise<RateLimitResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const resolved = await ipIdentity("signIn");

  if ("result" in resolved) {
    return resolved.result;
  }

  const target = RATE_LIMITS.signIn;
  const ceiling = RATE_LIMITS.signInIp;

  const [perTarget, perIp] = await Promise.all([
    checkKey(
      "signIn",
      `${resolved.identity}|email:${normalizedEmail}`,
      target.limit,
      target.windowMs,
    ),
    checkKey(
      "signInIp",
      resolved.identity,
      ceiling.limit,
      ceiling.windowMs,
    ),
  ]);

  if (!perTarget.ok) {
    return perTarget;
  }

  return perIp;
}
