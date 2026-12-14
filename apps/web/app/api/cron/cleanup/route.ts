import { createHash, timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import {
  deleteExpiredSessions,
  deleteStaleRateLimits,
} from "@egyptian-law/db";

export const runtime = "nodejs";

// Keep counters well past their longest window (1 hour) so a slow client
// cannot have a live window deleted underneath it.
const RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000;

/** Constant-time bearer comparison; an unset secret always fails closed. */
function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;

  if (!secret) {
    return false;
  }

  const provided = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;

  return timingSafeEqual(
    createHash("sha256").update(provided).digest(),
    createHash("sha256").update(expected).digest(),
  );
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    console.warn("cleanup route rejected", { reason: "invalid or missing secret" });

    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const now = new Date();

  const rateLimitsDeleted = await deleteStaleRateLimits(
    new Date(now.getTime() - RATE_LIMIT_RETENTION_MS),
  );
  const sessionsDeleted = await deleteExpiredSessions(now);

  console.info("cleanup complete", { rateLimitsDeleted, sessionsDeleted });

  return NextResponse.json({ rateLimitsDeleted, sessionsDeleted });
}
