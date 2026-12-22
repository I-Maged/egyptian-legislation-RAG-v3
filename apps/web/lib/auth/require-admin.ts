import "server-only";

import { redirect } from "next/navigation";

import { getCurrentUser } from "./session";

/**
 * Authoritative admin check for server components. The proxy only verifies the
 * signed token; this checks the live session and the current database role.
 */
export async function requireAdmin() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/sign-in");
  }

  if (user.role !== "ADMIN") {
    redirect("/");
  }

  return user;
}
