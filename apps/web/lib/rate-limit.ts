import { createHash } from "node:crypto";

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

export type RateLimitScope = "signUp" | "signIn" | "chatUser" | "chatIp";

export const RATE_LIMITS: Record<
  RateLimitScope,
  { limit: number; windowMs: number }
> = {
  // Sign-up is the only unauthenticated endpoint that accepts a guessable
  // shared code, so it gets the tightest budget.
  signUp: { limit: 5, windowMs: 60 * 60_000 },
  signIn: { limit: 10, windowMs: 60 * 60_000 },
  chatUser: { limit: 20, windowMs: 60 * 60_000 },
  chatIp: { limit: 5, windowMs: 60 * 60_000 },
};

export type RateLimitResult =
  | { ok: true }
  | { ok: false; error: string; status: 429 | 503 };

/**
 * Take the last hop in a forwarding chain, never the first. A caller can set
 * the leftmost value; the platform/proxy that terminates the connection appends
 * the value we can actually trust.
 */
function lastForwardedValue(raw: string | null): string | null {
  if (!raw) return null;

  const values = raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const value = values[values.length - 1];

  if (!value || value.length > 45 || !/^[0-9a-fA-F:.]+$/.test(value)) {
    return null;
  }

  return value;
}

/**
 * Resolve the client IP from a source the caller cannot set.
 *
 * `x-vercel-forwarded-for` is set by Vercel itself: Vercel overwrites
 * `x-forwarded-for` rather than forwarding external values, specifically to
 * stop IP spoofing, and `x-vercel-forwarded-for` is the equivalent header that
 * stays trustworthy even when a proxy sits in front of Vercel. We therefore
 * use it in preference to `x-forwarded-for`, whose first value is caller input.
 *
 * Self-hosted deployments can opt into their own trusted reverse proxy with
 * `TRUST_PROXY_HEADERS=true`; only then is the last `x-forwarded-for` value
 * used. Without either source there is no trustworthy IP — callers of IP-scoped
 * limits are rejected in production rather than guessing freely.
 */
export function getClientIp(requestHeaders: Headers): string | null {
  const vercelIp = lastForwardedValue(
    requestHeaders.get("x-vercel-forwarded-for"),
  );

  if (vercelIp) {
    return vercelIp;
  }

  if (process.env.TRUST_PROXY_HEADERS !== "true") {
    return null;
  }

  return lastForwardedValue(requestHeaders.get("x-forwarded-for"));
}

/** One-way, non-reversible id for the database key — no raw IP or user id. */
function scopeKey(scope: RateLimitScope, identity: string): string {
  const hash = createHash("sha256").update(identity).digest("hex").slice(0, 24);

  return `${scope}:${hash}`;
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
  const { limit, windowMs } = RATE_LIMITS[scope];

  let identity: string;

  if (scope === "chatUser") {
    if (!userId) {
      throw new Error("chatUser requires a user id");
    }

    identity = `user:${userId}`;
  } else {
    const ip = getClientIp(await headers());

    if (ip) {
      identity = `ip:${ip}`;
    } else if (process.env.NODE_ENV !== "production") {
      // Dev/test have no platform proxy; a single bucket keeps the limits
      // exerciseable locally. Production deliberately does not get this path.
      identity = "ip:local";
    } else {
      console.error("rate limit: no trusted IP source", { scope });

      return {
        ok: false,
        error: RATE_LIMIT_CONFIG_ERROR,
        status: 503,
      };
    }
  }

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
