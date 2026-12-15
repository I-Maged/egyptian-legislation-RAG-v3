import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "../client";
import { consume, deleteStaleRateLimits } from "./rate-limit.repository";
import { deleteExpiredSessions } from "./session.repository";

const suffix = Date.now().toString(36);
const keyPrefix = `rate-limit-test-${suffix}-`;
const userId = `rate-limit-user-${suffix}`;

const HOUR_MS = 60 * 60_000;

beforeAll(async () => {
  await prisma.user.create({
    data: {
      id: userId,
      email: `rate-limit-test-${suffix}@example.com`,
      passwordHash: "test-hash",
      name: "Rate Limit Test",
    },
  });
});

afterAll(async () => {
  await prisma.rateLimit.deleteMany({
    where: { key: { startsWith: keyPrefix } },
  });
  // Cascades the sessions created below.
  await prisma.user.deleteMany({ where: { id: userId } });

  await prisma.$disconnect();
});

describe("rate limit repository", () => {
  it("allows calls under the limit and rejects the one over it", async () => {
    const key = `${keyPrefix}under-limit`;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await consume(key, 5, HOUR_MS)).toBe(true);
    }

    expect(await consume(key, 5, HOUR_MS)).toBe(false);
    expect((await prisma.rateLimit.findUnique({ where: { key } }))?.count).toBe(6);
  });

  it("resets the window once it has elapsed", async () => {
    const key = `${keyPrefix}window-reset`;

    expect(await consume(key, 2, HOUR_MS)).toBe(true);
    expect(await consume(key, 2, HOUR_MS)).toBe(true);
    expect(await consume(key, 2, HOUR_MS)).toBe(false);

    // `now()` is evaluated by Postgres, so fake timers cannot advance it.
    await prisma.rateLimit.update({
      where: { key },
      data: { windowStart: new Date(Date.now() - 2 * HOUR_MS) },
    });

    expect(await consume(key, 2, HOUR_MS)).toBe(true);
    expect((await prisma.rateLimit.findUnique({ where: { key } }))?.count).toBe(1);
  });

  it("deletes only stale rate-limit rows", async () => {
    const staleKey = `${keyPrefix}stale`;
    const freshKey = `${keyPrefix}fresh`;

    await prisma.rateLimit.createMany({
      data: [
        {
          key: staleKey,
          count: 3,
          windowStart: new Date(Date.now() - 48 * HOUR_MS),
        },
        { key: freshKey, count: 1, windowStart: new Date() },
      ],
    });

    const deleted = await deleteStaleRateLimits(
      new Date(Date.now() - 24 * HOUR_MS),
    );

    expect(deleted).toBeGreaterThanOrEqual(1);
    expect(await prisma.rateLimit.findUnique({ where: { key: staleKey } })).toBeNull();
    expect(await prisma.rateLimit.findUnique({ where: { key: freshKey } })).not.toBeNull();
  });

  it("deletes only expired sessions", async () => {
    const expired = await prisma.session.create({
      data: {
        userId,
        tokenHash: `${keyPrefix}expired-session`,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const live = await prisma.session.create({
      data: {
        userId,
        tokenHash: `${keyPrefix}live-session`,
        expiresAt: new Date(Date.now() + HOUR_MS),
      },
    });

    const deleted = await deleteExpiredSessions(new Date());

    expect(deleted).toBeGreaterThanOrEqual(1);
    expect(await prisma.session.findUnique({ where: { id: expired.id } })).toBeNull();
    expect(await prisma.session.findUnique({ where: { id: live.id } })).not.toBeNull();
  });
});
