export const MIN_RATIO_DENOMINATOR = 10;

export interface GuardedRate {
  value: string;
  detail: string;
  suppressed: boolean;
}

/**
 * Ratios stay unrendered until the denominator is large enough to be
 * meaningful; below that the card shows an em dash plus the raw counts.
 */
export function formatGuardedRate(part: number, whole: number): GuardedRate {
  const detail = `${part}/${whole}`;

  if (whole < MIN_RATIO_DENOMINATOR) {
    return { value: "—", detail, suppressed: true };
  }

  const percentage = Math.round((part / whole) * 1000) / 10;

  return { value: `${percentage}%`, detail, suppressed: false };
}
