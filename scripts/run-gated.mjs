// Cross-platform wrapper for gated test suites.
//
// Usage:
//   node scripts/run-gated.mjs NAME=VALUE [NAME=VALUE ...] -- <command> [args ...]
//
// NAME=VALUE pairs are the single source of truth: this script writes them into
// the environment it hands to the child command, then verifies the values it
// is about to use. A bare NAME is an expectation only (not set by this script)
// and must already be present in the environment.
//
// This avoids shell-specific `set NAME=VALUE`, keeps all variables in one list,
// and propagates the child's exit status.

import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const separator = args.indexOf("--");

if (separator < 0) {
  console.error("run-gated: expected '--' before the command to run");
  process.exit(2);
}

const specs = args.slice(0, separator);
const command = args.slice(separator + 1);

if (command.length === 0) {
  console.error("run-gated: no command supplied after '--'");
  process.exit(2);
}

const childEnv = { ...process.env };
const expectations = [];

for (const spec of specs) {
  const equals = spec.indexOf("=");

  if (equals > 0) {
    const name = spec.slice(0, equals);
    const value = spec.slice(equals + 1);

    childEnv[name] = value;
    expectations.push({ name, value });
  } else if (spec.length > 0) {
    // Expect-only: this script does not set it, so it must already exist.
    expectations.push({ name: spec });
  } else {
    console.error("run-gated: empty variable specification");
    process.exit(2);
  }
}

const problems = [];

for (const { name, value } of expectations) {
  const actual = childEnv[name];

  if (value === undefined) {
    if (actual === undefined || actual === "") {
      problems.push(`${name} is not set`);
    }
  } else if (actual !== value) {
    problems.push(
      `${name} is ${
        actual === undefined ? "unset" : JSON.stringify(actual)
      }, expected ${JSON.stringify(value)}`,
    );
  }
}

if (problems.length > 0) {
  console.error(
    "run-gated: required test gate not satisfied:\n  " + problems.join("\n  "),
  );
  process.exit(1);
}

const result = spawnSync(command[0], command.slice(1), {
  env: childEnv,
  stdio: "inherit",
  // Windows needs a shell to resolve the `vitest.cmd` shim; on POSIX, pass
  // arguments directly so their boundaries are preserved.
  shell: process.platform === "win32",
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
