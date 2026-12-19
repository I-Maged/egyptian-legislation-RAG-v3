// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const webRoot = [
  resolve(process.cwd(), "apps/web"),
  resolve(process.cwd()),
].find(
  (candidate) =>
    existsSync(join(candidate, "app")) && existsSync(join(candidate, "lib")),
);

if (!webRoot) {
  throw new Error("Cannot locate apps/web");
}

const SKIPPED_DIRECTORIES = new Set(["node_modules", ".next", "public"]);

function collectSourceFiles(directory: string): string[] {
  const files: string[] = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) {
        files.push(...collectSourceFiles(join(directory, entry.name)));
      }

      continue;
    }

    if (
      /\.(?:ts|tsx)$/.test(entry.name) &&
      !/\.(?:test|spec)\.(?:ts|tsx)$/.test(entry.name)
    ) {
      files.push(join(directory, entry.name));
    }
  }

  return files;
}

const DIRECT_OLLAMA_CONSTRUCTION =
  /\bnew\s+Ollama(?:Embedding|Generation)Provider\b/;

describe("web model providers", () => {
  it("never constructs an Ollama provider directly", () => {
    const files = collectSourceFiles(webRoot!);

    expect(files.length).toBeGreaterThan(0);

    const offenders = files
      .filter((file) =>
        DIRECT_OLLAMA_CONSTRUCTION.test(readFileSync(file, "utf8")),
      )
      .map((file) => relative(webRoot!, file));

    expect(offenders).toEqual([]);
  });
});
