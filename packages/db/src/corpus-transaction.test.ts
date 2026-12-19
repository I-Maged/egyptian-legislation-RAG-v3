import { describe, expect, it } from "vitest";

import { resolveCorpusTransactionOptions } from "./corpus-transaction";

describe("resolveCorpusTransactionOptions", () => {
  it("uses the defaults when both variables are unset", () => {
    expect(resolveCorpusTransactionOptions({})).toEqual({
      timeout: 60_000,
      maxWait: 10_000,
    });
  });

  it("uses the defaults for empty and whitespace-only values", () => {
    expect(
      resolveCorpusTransactionOptions({
        CORPUS_LOAD_TRANSACTION_TIMEOUT_MS: "",
        CORPUS_LOAD_TRANSACTION_MAX_WAIT_MS: "   ",
      }),
    ).toEqual({
      timeout: 60_000,
      maxWait: 10_000,
    });
  });

  it("honours both values when set", () => {
    expect(
      resolveCorpusTransactionOptions({
        CORPUS_LOAD_TRANSACTION_TIMEOUT_MS: "600000",
        CORPUS_LOAD_TRANSACTION_MAX_WAIT_MS: "60000",
      }),
    ).toEqual({
      timeout: 600_000,
      maxWait: 60_000,
    });
  });

  it.each(["abc", "0", "-5", "1.5"])(
    "rejects %s for the timeout",
    (value) => {
      expect(() =>
        resolveCorpusTransactionOptions({
          CORPUS_LOAD_TRANSACTION_TIMEOUT_MS: value,
        }),
      ).toThrow(
        `CORPUS_LOAD_TRANSACTION_TIMEOUT_MS must be a positive integer, got "${value}"`,
      );
    },
  );

  it.each(["abc", "0", "-5", "1.5"])(
    "rejects %s for the max wait",
    (value) => {
      expect(() =>
        resolveCorpusTransactionOptions({
          CORPUS_LOAD_TRANSACTION_MAX_WAIT_MS: value,
        }),
      ).toThrow(
        `CORPUS_LOAD_TRANSACTION_MAX_WAIT_MS must be a positive integer, got "${value}"`,
      );
    },
  );
});
