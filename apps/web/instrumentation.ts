import type { Instrumentation } from "next";

const REQUIRED_PRODUCTION_ENV = ["AUTH_SECRET", "DATABASE_URL"] as const;

export async function register() {
  // Next calls register in every runtime; only Node can load the app's
  // provider stack (and Prisma). Dynamic import keeps edge bundling clean.
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  // Fail server start with every missing variable named (never their values),
  // rather than surfacing a missing AUTH_SECRET on the first sign-in.
  if (process.env.NODE_ENV === "production") {
    const missing = REQUIRED_PRODUCTION_ENV.filter(
      (name) => !process.env[name]?.trim(),
    );

    if (missing.length > 0) {
      throw new Error(
        `Missing required production environment variable${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}. Set them in the deployment environment.`,
      );
    }
  }

  const { resolveModelConfig } = await import("@egyptian-law/rag");

  // Fail server start with the full, per-variable message before any question
  // reaches a provider.
  resolveModelConfig(process.env);

  if (process.env.SENTRY_DSN?.trim()) {
    await import("./sentry.server.config");
  }
}

export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.SENTRY_DSN?.trim()) {
    return;
  }

  const Sentry = await import("@sentry/nextjs");

  Sentry.captureRequestError(error, request, context);
};
