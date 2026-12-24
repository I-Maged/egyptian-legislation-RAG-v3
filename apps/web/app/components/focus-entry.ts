export function focusEntryIndex({
  shiftKey,
  count,
}: {
  shiftKey: boolean;
  count: number;
}): number | null {
  if (count <= 0) return null;
  return shiftKey ? count - 1 : 0;
}
