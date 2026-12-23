export const MIN_RATIO_DENOMINATOR = 10;

export interface GuardedRate {
  value: string;
  detail: string;
  suppressed: boolean;
}

/**
 * Ratios stay unrendered until the denominator is large enough to be
 * meaningful; below that the card shows the raw counts as its value.
 */
export function formatGuardedRate(part: number, whole: number): GuardedRate {
  if (whole < MIN_RATIO_DENOMINATOR) {
    return {
      value: `${part} of ${whole}`,
      detail: "",
      suppressed: true,
    };
  }

  const detail = `${part}/${whole}`;
  const percentage = Math.round((part / whole) * 1000) / 10;

  return { value: `${percentage}%`, detail, suppressed: false };
}
