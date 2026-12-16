import type { Metadata } from "next";
import { redirect } from "next/navigation";

import AuthForm from "@/app/components/auth-form";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "تسجيل الدخول — المساعد القانوني المصري",
};

export default async function SignInPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  return (
    <main className="auth-shell">
      <AuthForm />
    </main>
  );
}
