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

function lineOf(source: string, index: number): number {
  return source.slice(0, index).split("\n").length;
}

function firstNonCommentLine(source: string): string {
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (
      line === "" ||
      line.startsWith("//") ||
      line.startsWith("/*") ||
      line.startsWith("*")
    ) {
      continue;
    }

    return line;
  }

  return "";
}

const SERVER_ONLY_IMPORT = 'import "server-only";';
const SERVER_ONLY_MODULES = ["lib/rag.ts", "lib/rate-limit.ts"];

describe("web client env leaks", () => {
  it("never references NEXT_PUBLIC_ anywhere in apps/web", () => {
    const files = collectSourceFiles(webRoot!);

    expect(files.length).toBeGreaterThan(0);

    const offenders = files.flatMap((file) => {
      const source = readFileSync(file, "utf8");

      return [...source.matchAll(/NEXT_PUBLIC_[A-Za-z0-9_]*/g)].map(
        (match) =>
          `${relative(webRoot!, file)}:${lineOf(source, match.index ?? 0)}: ${match[0]}`,
      );
    });

    expect(offenders, "NEXT_PUBLIC_ must never appear in apps/web").toEqual([]);
  });

  it("only reads NODE_ENV from client components", () => {
    const files = collectSourceFiles(webRoot!);

    expect(files.length).toBeGreaterThan(0);

    const offenders = files.flatMap((file) => {
      const source = readFileSync(file, "utf8");

      if (!source.includes("use client")) {
        return [];
      }

      return [...source.matchAll(/process\.env\.([A-Za-z_$][\w$]*)/g)]
        .filter((match) => match[1] !== "NODE_ENV")
        .map(
          (match) =>
            `${relative(webRoot!, file)}:${lineOf(source, match.index ?? 0)}: process.env.${match[1]}`,
        );
    });

    expect(
      offenders,
      "Client components may only read process.env.NODE_ENV",
    ).toEqual([]);
  });

  it("marks secret-reading modules server-only", () => {
    const offenders = SERVER_ONLY_MODULES.flatMap((relativePath) => {
      const source = readFileSync(join(webRoot!, relativePath), "utf8");
      const firstLine = firstNonCommentLine(source);

      return firstLine === SERVER_ONLY_IMPORT
        ? []
        : [
            `${relativePath}: expected ${SERVER_ONLY_IMPORT} as the first non-comment line, found ${JSON.stringify(firstLine)}`,
          ];
    });

    expect(
      offenders,
      "Secret-reading modules must start with the server-only import",
    ).toEqual([]);
  });
});
