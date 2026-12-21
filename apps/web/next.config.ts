import { withSentryConfig } from "@sentry/nextjs/config";
import { config, parse } from "dotenv";
import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";

import { getAllowedOrigins } from "./lib/utils/allowed-origins";

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

export function loadRootEnv(dir = rootDir): void {
  const preExistingEnvKeys = new Set(Object.keys(process.env));

  config({ path: path.join(dir, ".env"), quiet: true });

  try {
    const localEnv = parse(readFileSync(path.join(dir, ".env.local"), "utf8"));

    for (const [key, value] of Object.entries(localEnv)) {
      if (!preExistingEnvKeys.has(key)) {
        process.env[key] = value;
      }
    }
  } catch (error) {
    if (
      !(error instanceof Error && "code" in error && error.code === "ENOENT")
    ) {
      throw error;
    }
  }
}

loadRootEnv();

const allowedOrigins = getAllowedOrigins();

const nextConfig: NextConfig = {
  // Required for the small production Docker image: `next build` emits
  // `apps/web/.next/standalone/server.js` with only the files needed at
  // runtime (no devDeps, no source tree).
  ...(process.env.VERCEL ? {} : ({ output: "standalone" } as const)),
  transpilePackages: [
    "@egyptian-law/rag",
    "@egyptian-law/db",
    "@egyptian-law/core",
    "@egyptian-law/ingestion",
    "@egyptian-law/generation",
    "@egyptian-law/evaluation",
  ],

  allowedDevOrigins: allowedOrigins,

  experimental: {
    serverActions: {
      allowedOrigins,
    },
  },
};

export default withSentryConfig(nextConfig, {
  ...(process.env.SENTRY_AUTH_TOKEN
    ? { authToken: process.env.SENTRY_AUTH_TOKEN }
    : {}),
  ...(process.env.SENTRY_ORG ? { org: process.env.SENTRY_ORG } : {}),
  ...(process.env.SENTRY_PROJECT
    ? { project: process.env.SENTRY_PROJECT }
    : {}),
  silent: true,
  widenClientFileUpload: false,
});
