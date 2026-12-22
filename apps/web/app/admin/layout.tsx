import { requireAdmin } from "@/lib/auth/require-admin";

/**
 * The proxy is an edge middleware and can only read the signed token, so a
 * deleted session row would still pass its coarse /admin gate. This layout is
 * the authoritative check: it verifies the hashed token against the session
 * table on every admin request.
 */
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAdmin();

  return <>{children}</>;
}
