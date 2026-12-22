import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "../client";
import { getAdminDashboardStats } from "./admin-stats.repository";

const suffix = Date.now().toString(36);
const userId = `admin-stats-window-user-${suffix}`;
const conversationId = `admin-stats-window-conv-${suffix}`;
const oldModel = `admin-stats-old-model-${suffix}`;
const newModel = `admin-stats-new-model-${suffix}`;

const DAY_MS = 24 * 60 * 60 * 1000;

beforeAll(async () => {
  const now = Date.now();
  const oldDate = new Date(now - 30 * DAY_MS);
  const newDate = new Date(now - 1000);

  await prisma.user.create({
    data: {
      id: userId,
      email: `admin-stats-window-${suffix}@example.com`,
      passwordHash: "test-hash",
      name: "Admin Stats Window Test",
    },
  });

  await prisma.conversation.create({
    data: { id: conversationId, userId, title: "Window test" },
  });

  await prisma.message.create({
    data: {
      conversationId,
      role: "ASSISTANT",
      content: "old answer",
      createdAt: oldDate,
      ragRun: {
        create: {
          model: oldModel,
          retrievalTimeMs: 100,
          generationTimeMs: 200,
          totalTimeMs: 300,
          createdAt: oldDate,
        },
      },
    },
  });

  await prisma.message.create({
    data: {
      conversationId,
      role: "ASSISTANT",
      content: "new answer",
      createdAt: newDate,
      ragRun: {
        create: {
          model: newModel,
          retrievalTimeMs: 110,
          generationTimeMs: 210,
          totalTimeMs: 320,
          createdAt: newDate,
        },
      },
    },
  });
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: userId } });
  await prisma.$disconnect();
});

describe("admin stats repository window", () => {
  it("excludes rag runs older than the requested window", async () => {
    const since = new Date(Date.now() - 7 * DAY_MS);

    const allTime = await getAdminDashboardStats(null);
    const windowed = await getAdminDashboardStats(since);

    const allTimeModels = allTime.ragPerformance.models.map((m) => m.model);
    const windowedModels = windowed.ragPerformance.models.map((m) => m.model);

    expect(allTimeModels).toContain(oldModel);
    expect(allTimeModels).toContain(newModel);
    expect(windowedModels).not.toContain(oldModel);
    expect(windowedModels).toContain(newModel);
    expect(allTime.ragPerformance.totalRuns).toBeGreaterThan(
      windowed.ragPerformance.totalRuns,
    );
  });
});
