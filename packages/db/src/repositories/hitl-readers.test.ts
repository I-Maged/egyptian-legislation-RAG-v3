import { beforeEach, describe, expect, it, vi } from "vitest";

const { findFirstMock, findManyMock, findUniqueMock } = vi.hoisted(() => ({
  findFirstMock: vi.fn(),
  findManyMock: vi.fn(),
  findUniqueMock: vi.fn(),
}));

vi.mock("../client", () => ({
  prisma: {
    lawSuggestion: {
      findFirst: findFirstMock,
      findMany: findManyMock,
      findUnique: findUniqueMock,
    },
  },
}));

import {
  getLawSuggestionForAdmin,
  listLawSuggestionsForAdmin,
} from "./hitl-admin.repository";
import { getLawSuggestionForUser } from "./hitl.repository";

describe("law suggestion readers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("scopes user suggestion reads to both id and owner", async () => {
    findFirstMock.mockResolvedValue({ id: "s1", userId: "u1" });

    await getLawSuggestionForUser("s1", "u1");

    expect(findFirstMock).toHaveBeenCalledWith({
      where: { id: "s1", userId: "u1" },
    });
  });

  it("keeps submitter identity on the explicitly admin readers", async () => {
    await getLawSuggestionForAdmin("s1");
    await listLawSuggestionsForAdmin("PENDING");

    expect(findUniqueMock).toHaveBeenCalledWith({
      where: { id: "s1" },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    expect(findManyMock).toHaveBeenCalledWith({
      where: { status: "PENDING" },
      orderBy: { createdAt: "desc" },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
  });
});
