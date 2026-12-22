// @vitest-environment node
import type { ErrorEvent } from "@sentry/nextjs";

import { describe, expect, it } from "vitest";

import { beforeSend, SENTRY_INIT_OPTIONS } from "./sentry-before-send";

const ARABIC_QUESTION =
  "ما هو حكم العمل الإضافي في قانون العمل المصري وما هي الحدود القصوى لساعات العمل اليومية وهل يجوز تشغيل العامل في أيام العطلات الرسمية وكيف تحسب الأجر الإضافي في هذه الحالات";

function makeErrorEvent(overrides: Partial<ErrorEvent> = {}): ErrorEvent {
  return {
    type: undefined,
    message: "Synthetic Sentry verification error",
    exception: {
      values: [
        {
          type: "Error",
          value: "Synthetic Sentry verification error",
          stacktrace: {
            frames: [
              {
                filename: "apps/web/app/api/chat/route.ts",
                function: "POST",
                lineno: 42,
                colno: 11,
                in_app: true,
              },
            ],
          },
        },
      ],
    },
    request: {
      url: "https://example.test/api/chat?question=secret",
      method: "POST",
      headers: {
        authorization: "Bearer super-secret-token",
        cookie: "session=super-secret-cookie",
      },
      cookies: { session: "super-secret-cookie" },
      data: { question: ARABIC_QUESTION },
      query_string: "question=secret",
    },
    user: {
      id: "user-123",
      email: "person@example.test",
      ip_address: "203.0.113.10",
    },
    ...overrides,
  };
}

describe("beforeSend", () => {
  it("strips request, cookies, body, user and identity while keeping the exception and stack", () => {
    const event = makeErrorEvent();

    const cleaned = beforeSend(event);

    expect(cleaned).toBeDefined();
    expect("request" in cleaned).toBe(false);
    expect("user" in cleaned).toBe(false);
    expect("extra" in cleaned).toBe(false);
    expect(cleaned.request).toBeUndefined();
    expect(cleaned.user).toBeUndefined();

    const serialized = JSON.stringify(cleaned);

    expect(serialized).not.toContain("super-secret-token");
    expect(serialized).not.toContain("super-secret-cookie");
    expect(serialized).not.toContain("question=secret");
    expect(serialized).not.toContain("person@example.test");
    expect(serialized).not.toContain("203.0.113.10");
    expect(serialized).not.toContain(ARABIC_QUESTION);
    expect(serialized).not.toContain("ما هو حكم");

    expect(cleaned.exception?.values?.[0]?.type).toBe("Error");
    expect(cleaned.exception?.values?.[0]?.value).toBe(
      "Synthetic Sentry verification error",
    );
    expect(cleaned.exception?.values?.[0]?.stacktrace?.frames).toEqual([
      {
        filename: "apps/web/app/api/chat/route.ts",
        function: "POST",
        lineno: 42,
        colno: 11,
        in_app: true,
      },
    ]);
    expect(cleaned.tags?.["http.request.method"]).toBe("POST");
    expect(cleaned.tags?.["url.path"]).toBe("/api/chat");
  });

  it("normalizes tagged exception and event messages while keeping stack frames", () => {
    const frames = [
      {
        filename: "apps/web/app/api/chat/route.ts",
        function: "POST",
        lineno: 100,
        colno: 5,
        in_app: true,
      },
    ];
    const mechanism = { type: "generic", handled: true };
    const event = makeErrorEvent({
      message: "رمز الوصول غير صالح",
      logentry: { message: "فشل الطلب: Provider echoed the query" },
      exception: {
        values: [
          {
            type: "ProviderRequestError",
            value: "رمز الوصول غير صالح",
            mechanism,
            stacktrace: { frames },
          },
          {
            type: "Error",
            value: "فشل الطلب: Provider echoed the query",
            stacktrace: { frames },
          },
        ],
      },
      tags: {
        route: "/api/chat",
        "privacy.normalized": "1",
      },
    });

    const cleaned = beforeSend(event);

    expect(cleaned.message).toBe("[normalized]");
    expect(cleaned.logentry?.message).toBe("[normalized]");
    expect(cleaned.exception?.values?.map((exception) => exception.value)).toEqual(
      ["[normalized]", "[normalized]"],
    );
    expect(cleaned.exception?.values?.[0]?.type).toBe("ProviderRequestError");
    expect(cleaned.exception?.values?.[0]?.mechanism).toEqual(mechanism);
    expect(cleaned.exception?.values?.[0]?.stacktrace?.frames).toEqual(frames);
    expect(cleaned.exception?.values?.[1]?.stacktrace?.frames).toEqual(frames);
    expect(cleaned.tags?.["privacy.normalized"]).toBe("1");
  });

  it("keeps short Arabic app messages but redacts Arabic runs over 120 characters", () => {
    for (const shortMessage of [
      "رمز الوصول غير صالح",
      "السؤال لا يمكن أن يكون فارغًا",
    ]) {
      const shortEvent = makeErrorEvent({
        exception: {
          values: [{ type: "Error", value: shortMessage }],
        },
      });

      expect(beforeSend(shortEvent).exception?.values?.[0]?.value).toBe(
        shortMessage,
      );
    }

    const atLimit = "ا".repeat(120);
    const atLimitEvent = makeErrorEvent({
      exception: {
        values: [{ type: "Error", value: atLimit }],
      },
    });
    expect(beforeSend(atLimitEvent).exception?.values?.[0]?.value).toBe(
      atLimit,
    );

    const overLimit = "ا".repeat(121);
    const overLimitEvent = makeErrorEvent({
      exception: {
        values: [{ type: "Error", value: overLimit }],
      },
    });
    expect(beforeSend(overLimitEvent).exception?.values?.[0]?.value).toBe(
      "[redacted]",
    );

    const longEvent = makeErrorEvent({
      exception: {
        values: [{ type: "Error", value: `فشل الطلب: ${ARABIC_QUESTION}` }],
      },
    });
    const longValue = beforeSend(longEvent).exception?.values?.[0]?.value;

    expect(longValue).not.toContain("ما هو حكم");
    expect(longValue).toContain("[redacted]");
  });

  it("caps exception messages at 300 characters", () => {
    const event = makeErrorEvent({
      exception: {
        values: [{ type: "Error", value: "E".repeat(400) }],
      },
    });

    const value = beforeSend(event).exception?.values?.[0]?.value;

    expect(value).toHaveLength(300);
    expect(value).toBe("E".repeat(300));
  });

  it("drops body-bearing and console breadcrumbs and scrubs the rest", () => {
    const event = makeErrorEvent({
      breadcrumbs: [
        {
          category: "http",
          message: "safe request",
          data: {
            url: "https://example.test/api/chat?question=secret",
            method: "POST",
            "url.query": "question=secret",
          },
        },
        {
          category: "http",
          data: {
            request_body: JSON.stringify({ question: ARABIC_QUESTION }),
          },
        },
        {
          category: "http",
          data: {
            response: { body: "answer that must never leave the server" },
          },
        },
        {
          category: "http",
          data: {
            request: { data: { question: ARABIC_QUESTION } },
          },
        },
        {
          category: "console",
          message: "[rag] unresolved citations",
          data: {
            arguments: [
              "[rag] unresolved citations",
              { question: "السؤال لا يمكن أن يكون فارغًا" },
            ],
          },
        },
        {
          category: "navigation",
          message: "auth",
          data: {
            authorization: "Bearer super-secret-token",
            cookie: "session=super-secret-cookie",
          },
        },
      ],
    });

    const cleaned = beforeSend(event);
    const serialized = JSON.stringify(cleaned);

    expect(cleaned.breadcrumbs).toHaveLength(2);
    expect(cleaned.breadcrumbs?.[0]).toEqual({
      category: "http",
      message: "safe request",
      data: {
        url: "https://example.test/api/chat",
        method: "POST",
      },
    });
    expect(cleaned.breadcrumbs?.[1]).toEqual({
      category: "navigation",
      message: "auth",
      data: {},
    });
    expect(serialized).not.toContain("super-secret-token");
    expect(serialized).not.toContain("super-secret-cookie");
    expect(serialized).not.toContain("question=secret");
    expect(serialized).not.toContain(ARABIC_QUESTION);
    expect(serialized).not.toContain("السؤال لا يمكن أن يكون فارغًا");
    expect(serialized).not.toContain("answer that must never leave");
  });

  it("strips query strings from the nextjs request path context", () => {
    const event = makeErrorEvent({
      contexts: {
        nextjs: {
          request_path: "/api/chat?question=secret",
          router_kind: "App Router",
          router_path: "/api/chat",
          route_type: "route",
        },
      },
    });

    const cleaned = beforeSend(event);

    expect(cleaned.contexts?.nextjs?.request_path).toBe("/api/chat");
    expect(cleaned.contexts?.nextjs?.router_path).toBe("/api/chat");
  });
});

describe("SENTRY_INIT_OPTIONS", () => {
  it("disables every data collection category explicitly", () => {
    const dataCollection = SENTRY_INIT_OPTIONS.dataCollection;

    expect(SENTRY_INIT_OPTIONS.tracesSampleRate).toBe(0);
    expect(SENTRY_INIT_OPTIONS.beforeSend).toBe(beforeSend);
    expect(SENTRY_INIT_OPTIONS.beforeSendLog()).toBeNull();

    expect(Object.keys(dataCollection).sort()).toEqual(
      [
        "cookies",
        "databaseQueryData",
        "frameContextLines",
        "genAI",
        "graphQL",
        "httpBodies",
        "httpHeaders",
        "mcp",
        "queues",
        "stackFrameVariables",
        "urlQueryParams",
        "userInfo",
      ].sort(),
    );
    expect(dataCollection.userInfo).toBe(false);
    expect(dataCollection.cookies).toBe(false);
    expect(dataCollection.httpHeaders).toBe(false);
    expect(dataCollection.urlQueryParams).toBe(false);
    expect(dataCollection.graphQL).toEqual({
      document: false,
      variables: false,
    });
    expect(dataCollection.genAI).toEqual({ inputs: false, outputs: false });
    expect(dataCollection.mcp).toEqual({ inputs: false, outputs: false });
    expect(dataCollection.databaseQueryData).toBe(false);
    expect(dataCollection.queues).toBe(false);
    expect(dataCollection.httpBodies).toEqual([]);
    expect(dataCollection.stackFrameVariables).toBe(false);
    expect(dataCollection.frameContextLines).toBe(0);
  });
});
