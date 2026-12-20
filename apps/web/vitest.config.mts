import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";

import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],

  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      // Vitest does not set Next's `react-server` condition, so the real
      // `server-only` package would throw on import in tests. Next still
      // resolves the real package for the build and runtime.
      "server-only": fileURLToPath(
        new URL("./test/stubs/server-only.ts", import.meta.url),
      ),
    },
  },

  test: {
    environment: "jsdom",

    setupFiles: ["./test/setup.ts"],

    css: false,
  },
});
