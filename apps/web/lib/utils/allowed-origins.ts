const DEFAULT_LOCAL_ORIGINS = ["localhost:3000"];

/** One env var drives both the dev-origin and server-action allow lists. */
export function parseAllowedOrigins(raw: string | undefined): string[] {
  const configured = (raw ?? "")
    .split(",")
    .map((origin) => origin.trim().toLowerCase())
    .filter(Boolean);

  return [...new Set([...DEFAULT_LOCAL_ORIGINS, ...configured])];
}

export function getAllowedOrigins(): string[] {
  return parseAllowedOrigins(process.env.ALLOWED_SERVER_ACTION_ORIGINS);
}
