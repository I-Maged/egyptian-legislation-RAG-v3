export const MIN_WORST_RUNS = 3;

export function shouldShowWorstRuns(totalRuns: number): boolean {
  return totalRuns >= MIN_WORST_RUNS;
}
