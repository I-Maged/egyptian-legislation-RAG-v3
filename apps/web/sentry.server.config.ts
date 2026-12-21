import * as Sentry from "@sentry/nextjs";

import { SENTRY_INIT_OPTIONS } from "./lib/sentry-before-send";

const environment =
  process.env.SENTRY_ENVIRONMENT?.trim() ||
  (process.env.VERCEL ? "production" : process.env.NODE_ENV);

Sentry.init({
  ...SENTRY_INIT_OPTIONS,
  dsn: process.env.SENTRY_DSN,
  environment,
  release: process.env.VERCEL_GIT_COMMIT_SHA,
});
