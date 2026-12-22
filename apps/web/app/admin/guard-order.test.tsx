import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminMock } = vi.hoisted(() => ({
  requireAdminMock: vi.fn(),
}));

vi.mock("@/lib/auth/require-admin", () => ({
  requireAdmin: requireAdminMock,
}));

vi.mock("@egyptian-law/db", () => ({
  getAdminDashboardStats: vi.fn(),
  getCorpusAnalytics: vi.fn(),
  getFeedbackStats: vi.fn(),
  getConversationForAdmin: vi.fn(),
  PERCENTILE_SAMPLE_LIMIT: 1000,
}));

import {
  getAdminDashboardStats,
  getConversationForAdmin,
  getCorpusAnalytics,
  getFeedbackStats,
} from "@egyptian-law/db";

import AdminPage from "./page";
import AdminConversationPage from "./conversations/[id]/page";

describe("admin page guard order", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminMock.mockRejectedValue(new Error("NEXT_REDIRECT:/"));
  });

  it("does not query the dashboard before requireAdmin succeeds", async () => {
    await expect(
      AdminPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow("NEXT_REDIRECT:/");

    expect(requireAdminMock).toHaveBeenCalledTimes(1);
    expect(getCorpusAnalytics).not.toHaveBeenCalled();
    expect(getAdminDashboardStats).not.toHaveBeenCalled();
    expect(getFeedbackStats).not.toHaveBeenCalled();
  });

  it("does not query an admin conversation before requireAdmin succeeds", async () => {
    await expect(
      AdminConversationPage({ params: Promise.resolve({ id: "conv-1" }) }),
    ).rejects.toThrow("NEXT_REDIRECT:/");

    expect(requireAdminMock).toHaveBeenCalledTimes(1);
    expect(getConversationForAdmin).not.toHaveBeenCalled();
  });
});
