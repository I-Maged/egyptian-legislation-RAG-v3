export async function register() {
  // Next calls register in every runtime; only Node can load the app's
  // provider stack (and Prisma). Dynamic import keeps edge bundling clean.
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { resolveModelConfig } = await import("@egyptian-law/rag");

  // Fail server start with the full, per-variable message before any question
  // reaches a provider.
  resolveModelConfig(process.env);
}
