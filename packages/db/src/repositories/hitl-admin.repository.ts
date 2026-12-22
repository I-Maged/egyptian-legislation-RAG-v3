import { prisma } from "../client";

/**
 * Unscoped readers that include the submitter's identity. These are only for
 * admin-guarded callers; user-facing paths must use getLawSuggestionForUser or
 * listUserLawSuggestions from hitl.repository.ts instead.
 */
export async function listLawSuggestionsForAdmin(
  status?:
    | "PENDING"
    | "UNDER_REVIEW"
    | "APPROVED"
    | "REJECTED"
    | "APPLIED"
    | "FAILED",
) {
  const where = status ? { status } : {};
  return prisma.lawSuggestion.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { id: true, name: true, email: true } },
    },
  });
}

export async function getLawSuggestionForAdmin(id: string) {
  return prisma.lawSuggestion.findUnique({
    where: { id },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
}
