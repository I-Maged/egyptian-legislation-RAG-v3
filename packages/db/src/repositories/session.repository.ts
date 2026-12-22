import { prisma } from "../client";

export interface CreateSessionInput {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  lastUsedAt: Date;
  user: {
    role: "USER" | "ADMIN";
  };
}

const select = {
  id: true,
  userId: true,
  tokenHash: true,
  expiresAt: true,
  lastUsedAt: true,
  user: { select: { role: true } },
} as const;

export async function createSession(
  input: CreateSessionInput,
): Promise<SessionRecord> {
  return prisma.session.create({
    data: {
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
    },
    select,
  });
}

/** Never pass the raw token here — only its hash. */
export async function findSessionByTokenHash(
  tokenHash: string,
): Promise<SessionRecord | null> {
  return prisma.session.findUnique({ where: { tokenHash }, select });
}

export async function touchSession(id: string): Promise<void> {
  await prisma.session.update({
    where: { id },
    data: { lastUsedAt: new Date() },
  });
}

export async function deleteSessionByTokenHash(tokenHash: string): Promise<void> {
  await prisma.session.deleteMany({ where: { tokenHash } });
}

export async function deleteSessionsForUser(userId: string): Promise<number> {
  const result = await prisma.session.deleteMany({ where: { userId } });
  return result.count;
}

/** Delete sessions that expired before `olderThan`. Returns rows removed. */
export async function deleteExpiredSessions(olderThan: Date): Promise<number> {
  const result = await prisma.session.deleteMany({
    where: { expiresAt: { lt: olderThan } },
  });
  return result.count;
}
