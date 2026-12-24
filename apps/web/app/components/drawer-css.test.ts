import { existsSync, readFileSync } from "node:fs";

import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const cssRoot = [
  resolve(process.cwd(), "apps/web/app/styles"),
  resolve(process.cwd(), "app/styles"),
].find((candidate) => existsSync(resolve(candidate, "base.css")));

if (!cssRoot) throw new Error("Cannot locate apps/web/app/styles");

const css = [
  "base.css",
  "layout.css",
  "chat.css",
  "workspace.css",
  "sidebar.css",
  "chat-responsive.css",
  "admin.css",
  "auth.css",
  "admin-responsive.css",
]
  .map((file) => readFileSync(resolve(cssRoot, file), "utf8"))
  .join("\n");

/** Extract a selector's rule body without depending on formatting. */
function ruleBody(selector: string, source = css): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rule = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{`, "m").exec(source);

  if (!rule) throw new Error(`Missing CSS rule: ${selector}`);

  const start = rule.index + rule[0].length;
  let depth = 1;
  let end = start;

  while (end < source.length && depth > 0) {
    if (source[end] === "{") depth += 1;
    if (source[end] === "}") depth -= 1;
    end += 1;
  }

  return source.slice(start, end - 1);
}

/** Extract the body of a top-level @media block. */
function mediaBody(query: string): string {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rule = new RegExp(`@media\\s*${escaped}\\s*\\{`, "m").exec(css);

  if (!rule) throw new Error(`Missing media query: ${query}`);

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

function zIndex(selector: string): number {
  const match = /\bz-index\s*:\s*(-?\d+)\s*;/i.exec(ruleBody(selector));
  if (!match) throw new Error(`Missing z-index for ${selector}`);
  return Number(match[1]);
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

  it("hides drawer-only controls and shows the column at desktop width", () => {
    const desktop = mediaBody("(min-width: 1024px)");

    for (const selector of [
      ".menu-toggle",
      ".sidebar-head",
      ".sidebar-close",
      ".sidebar-backdrop",
    ]) {
      expect(ruleBody(selector, desktop)).toMatch(/display\s*:\s*none/);
    }

    expect(ruleBody(".app-sidebar", desktop)).toMatch(
      /visibility\s*:\s*visible/,
    );
    expect(ruleBody(".app-sidebar", desktop)).toMatch(/transform\s*:\s*none/);
    expect(ruleBody(".app-sidebar--open", desktop)).toMatch(
      /transform\s*:\s*none/,
    );
  });

  it("caps assistant answers at a readable 68ch measure", () => {
    expect(
      ruleBody(".message.assistant .message-body"),
    ).toMatch(/max-width\s*:\s*68ch/);
  });

  it("keeps the citation modal above the drawer and backdrop", () => {
    expect(zIndex(".app-sidebar")).toBeGreaterThan(
      zIndex(".sidebar-backdrop"),
    );
    expect(zIndex(".citation-overlay")).toBeGreaterThan(
      zIndex(".app-sidebar"),
    );
  });
});
