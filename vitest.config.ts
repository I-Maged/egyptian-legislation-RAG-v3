import { defineConfig, mergeConfig } from "vitest/config";

// NOTE: explicit `.mts` extension is required by Vite's native config loader (plain Node `import()`).
// @ts-expect-error TS5097: `allowImportingTsExtensions` can't be enabled because `npm run build` uses `tsc` emit.
import webConfig from "./apps/web/vitest.config.mts";

export default defineConfig({
  test: {
    // Corpus tests can prune stale rows; serialise files so one suite cannot
    // delete another suite's fixtures mid-test.
    fileParallelism: false,
    projects: [
      {
        test: {
          name: "packages",
          root: ".",
          include: ["packages/**/*.{test,spec}.?(c|m)[jt]s"],
          exclude: ["**/node_modules/**", "**/dist/**"],
          fileParallelism: false,
        },
      },
      mergeConfig({ test: { name: "web", root: "./apps/web" } }, webConfig),
    ],
  },
});
