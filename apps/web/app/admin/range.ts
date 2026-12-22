export type AdminRange = "24h" | "7d" | "30d" | "all";

export const ADMIN_RANGES: ReadonlyArray<{
  value: AdminRange;
  label: string;
}> = [
  { value: "24h", label: "24h" },
  { value: "7d", label: "7d" },
  { value: "30d", label: "30d" },
  { value: "all", label: "All time" },
];

export const DEFAULT_ADMIN_RANGE: AdminRange = "7d";

const RANGE_MS: Record<Exclude<AdminRange, "all">, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

export function parseAdminRange(
  value: string | string[] | undefined,
): AdminRange {
  const candidate = Array.isArray(value) ? value[0] : value;

  if (candidate === "24h" || candidate === "7d" || candidate === "30d") {
    return candidate;
  }

  if (candidate === "all") return "all";

  return DEFAULT_ADMIN_RANGE;
}

export function adminRangeSince(
  range: AdminRange,
  now: Date = new Date(),
): Date | null {
  if (range === "all") return null;

  return new Date(now.getTime() - RANGE_MS[range]);
}
