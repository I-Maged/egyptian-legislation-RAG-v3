import { prisma } from "../client";

/**
 * Fixed-window counter in Postgres (this stack has no Redis).
 *
 * One atomic statement: insert-or-increment, resetting the window when it has
 * elapsed. `ON CONFLICT ("key")` is valid because `key` is the primary key, so
 * concurrent callers cannot both read then write the same count. Returns false
 * once the current window's count exceeds `limit`.
 *
 * `windowStart` is timestamptz, so the `now() - interval` comparison needs no
 * session-timezone conversion.
 */
export async function consume(
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart")
    VALUES (${key}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimit"."windowStart" < now() - (${windowMs}::int * interval '1 millisecond')
        THEN 1
        ELSE "RateLimit"."count" + 1
      END,
      "windowStart" = CASE
        WHEN "RateLimit"."windowStart" < now() - (${windowMs}::int * interval '1 millisecond')
        THEN now()
        ELSE "RateLimit"."windowStart"
      END
    RETURNING "count"
  `;
  return Number(rows[0]?.count ?? 1) <= limit;
}

/** Delete counters whose window ended before `olderThan`. Returns rows removed. */
export async function deleteStaleRateLimits(olderThan: Date): Promise<number> {
  const result = await prisma.rateLimit.deleteMany({
    where: { windowStart: { lt: olderThan } },
  });
  return result.count;
}
