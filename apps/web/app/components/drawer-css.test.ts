import { existsSync, readFileSync } from "node:fs";

import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const cssPath = [
  resolve(process.cwd(), "apps/web/app/globals.css"),
  resolve(process.cwd(), "app/globals.css"),
].find((candidate) => existsSync(candidate));

if (!cssPath) throw new Error("Cannot locate apps/web/app/globals.css");

const css = readFileSync(cssPath, "utf8");

/** Extract a selector's rule body without depending on formatting. */
function ruleBody(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rule = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{`, "m").exec(css);

  if (!rule) throw new Error(`Missing CSS rule: ${selector}`);

  const start = rule.index + rule[0].length;
  let depth = 1;
  let end = start;

  while (end < css.length && depth > 0) {
    if (css[end] === "{") depth += 1;
    if (css[end] === "}") depth -= 1;
    end += 1;
  }

  return css.slice(start, end - 1);
}

function seconds(token: string): number {
  const match = /^(-?[\d.]+)(ms|s)?$/i.exec(token.trim());
  if (!match) return Number.NaN;

  const value = Number(match[1]);
  return match[2]?.toLowerCase() === "ms" ? value / 1000 : value;
}

/** Return [duration, delay] of the visibility transition, if there is one. */
function visibilityTiming(body: string): [number, number] | null {
  const transition = /transition\s*:\s*([^;]+);/i.exec(body)?.[1];
  if (!transition) return null;

  const visibility = transition
    .split(",")
    .map((part) => part.trim())
    .find((part) => /^visibility\b/i.test(part));

  if (!visibility) return null;

  const parts = visibility.split(/\s+/).slice(1);
  return [seconds(parts[0] ?? "0"), seconds(parts[1] ?? "0")];
}

function pixelValue(body: string, property: "width" | "height"): number {
  const match = new RegExp(
    `\\b${property}\\s*:\\s*([\\d.]+)\\s*px`,
    "i",
  ).exec(body);
  return match ? Number(match[1]) : 0;
}

describe("drawer stylesheet contract", () => {
  it("delays visibility on close but not on open", () => {
    const closed = visibilityTiming(ruleBody(".app-sidebar"));
    const open = visibilityTiming(ruleBody(".app-sidebar--open"));

    expect(closed).not.toBeNull();
    expect(open).not.toBeNull();
    expect(closed![1]).toBeGreaterThan(0);
    expect(open![1]).toBe(0);
  });

  it("leaves reduced motion without transitions", () => {
    expect(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?transition\s*:\s*none/i.test(
        css,
      ),
    ).toBe(true);
  });

  it("keeps 44px hit areas on both drawer controls", () => {
    for (const selector of [".menu-toggle", ".sidebar-close"]) {
      const body = ruleBody(selector);
      expect(pixelValue(body, "width")).toBeGreaterThanOrEqual(44);
      expect(pixelValue(body, "height")).toBeGreaterThanOrEqual(44);
    }
  });
});
