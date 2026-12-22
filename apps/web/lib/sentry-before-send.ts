import type {
  Breadcrumb,
  ErrorEvent,
  ExhaustiveDataCollection,
  NodeOptions,
} from "@sentry/nextjs";

// A pasted question or a provider error that echoes one is long free-form
// Arabic text; our own error messages are short Arabic strings that must stay
// readable for debugging. So only long Arabic runs are redacted, and every
// exception message is capped. This keeps short Arabic app errors intact while
// preventing a whole question from travelling to Sentry.
//
// Tagged provider/internal failures opt into full prose normalization because a
// short provider rejection can still echo the user's input in any language.
const MAX_ARABIC_RUN_LENGTH = 120;
const MAX_EXCEPTION_MESSAGE_LENGTH = 300;
const REDACTED = "[redacted]";
const NORMALIZED = "[normalized]";

const ARABIC_SCRIPT = "\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF";
// Include whitespace and common punctuation inside a run so an Arabic question
// is treated as one span despite the spaces between its words.
const ARABIC_RUN_PATTERN = new RegExp(
  `[${ARABIC_SCRIPT}][${ARABIC_SCRIPT}\\s\\u060C\\u061B\\u061F.,!?;:()"'\\-–—/\\\\]*`,
  "g",
);

const BODY_KEYS = new Set([
  "body",
  "requestbody",
  "responsebody",
  "requestpayload",
  "responsepayload",
  "httpbody",
]);

const SENSITIVE_KEYS = new Set([
  "authorization",
  "proxyauthorization",
  "cookie",
  "setcookie",
  "headers",
  "password",
  "passwd",
  "secret",
  "token",
  "apikey",
  "accesstoken",
  "refreshtoken",
]);

// Breadcrumbs that carry conversation content are dropped entirely. Key-based
// redaction is not enough here because a short Arabic question is allowed to
// survive in an exception message (it may be one of our own app errors), but it
// must never travel as breadcrumb payload.
const CONTENT_KEYS = new Set([
  "question",
  "questions",
  "answer",
  "answers",
  "prompt",
  "prompts",
  "completion",
  "completions",
  "content",
  "contents",
  "messages",
  "conversation",
  "conversations",
]);

const URL_KEYS = new Set(["url", "uri", "from", "to", "referrer", "requestpath", "path"]);

const QUERY_FIELD_KEYS = new Set(["urlquery", "urlfragment", "querystring", "query"]);

function normalizeKey(key: string): string {
  return key.replace(/[^a-z0-9]/gi, "").toLowerCase();
}

function redactLongArabicRuns(text: string): string {
  return text.replace(ARABIC_RUN_PATTERN, (run) =>
    run.length > MAX_ARABIC_RUN_LENGTH ? REDACTED : run,
  );
}

function sanitizeText(text: string): string {
  const redacted = redactLongArabicRuns(text);
  return redacted.length > MAX_EXCEPTION_MESSAGE_LENGTH
    ? redacted.slice(0, MAX_EXCEPTION_MESSAGE_LENGTH)
    : redacted;
}

function stripQueryAndFragment(value: string): string {
  const withoutHash = value.split("#", 1)[0] ?? "";
  return withoutHash.split("?", 1)[0] ?? "";
}

function toPathname(url: string): string {
  const stripped = stripQueryAndFragment(url);
  if (!stripped) {
    return "";
  }

  try {
    return new URL(stripped, "http://localhost").pathname;
  } catch {
    return stripped.startsWith("/") ? stripped : `/${stripped}`;
  }
}

function containsDroppedBreadcrumbData(
  value: unknown,
  parentKey = "",
): boolean {
  if (Array.isArray(value)) {
    return value.some((item) => containsDroppedBreadcrumbData(item, parentKey));
  }

  if (value === null || typeof value !== "object") {
    return false;
  }

  for (const [key, nested] of Object.entries(value)) {
    const normalized = normalizeKey(key);

    if (BODY_KEYS.has(normalized) || CONTENT_KEYS.has(normalized)) {
      return true;
    }

    if (
      (parentKey === "request" || parentKey === "response") &&
      (normalized === "data" || normalized === "payload")
    ) {
      return true;
    }

    if (containsDroppedBreadcrumbData(nested, normalized)) {
      return true;
    }
  }

  return false;
}

function sanitizeData(value: unknown): unknown {
  if (typeof value === "string") {
    return sanitizeText(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeData(item));
  }

  if (value === null || typeof value !== "object") {
    return value;
  }

  const sanitized: Record<string, unknown> = {};

  for (const [key, nested] of Object.entries(value)) {
    const normalized = normalizeKey(key);

    if (
      BODY_KEYS.has(normalized) ||
      SENSITIVE_KEYS.has(normalized) ||
      QUERY_FIELD_KEYS.has(normalized)
    ) {
      continue;
    }

    if (typeof nested === "string" && URL_KEYS.has(normalized)) {
      sanitized[key] = sanitizeText(stripQueryAndFragment(nested));
      continue;
    }

    sanitized[key] = sanitizeData(nested);
  }

  return sanitized;
}

function sanitizeBreadcrumbs(breadcrumbs: Breadcrumb[]): Breadcrumb[] {
  return breadcrumbs
    .filter(
      (breadcrumb) =>
        // Console integration is on by default in v11; app warnings can log
        // the user's question as an argument, so console breadcrumbs never
        // leave the server.
        breadcrumb.category !== "console" &&
        !containsDroppedBreadcrumbData(breadcrumb.data),
    )
    .map((breadcrumb) => {
      const sanitized: Breadcrumb = { ...breadcrumb };

      if (typeof sanitized.message === "string") {
        sanitized.message = sanitizeText(sanitized.message);
      }

      if (sanitized.data) {
        sanitized.data = sanitizeData(sanitized.data) as NonNullable<
          Breadcrumb["data"]
        >;
      }

      return sanitized;
    });
}

function sanitizeException(exception: NonNullable<NonNullable<ErrorEvent["exception"]>["values"]>[number]): void {
  if (typeof exception.value === "string") {
    exception.value = sanitizeText(exception.value);
  }

  const frames = exception.stacktrace?.frames;

  if (!frames) {
    return;
  }

  for (const frame of frames) {
    // Local variables and source-context lines can embed request values or
    // user text; the stack trace itself (file, function, line, column) is
    // enough to locate the failure.
    delete frame.vars;
    delete frame.context_line;
    delete frame.pre_context;
    delete frame.post_context;
  }
}

/**
 * Strips anything that could carry a user's question or identity before an
 * event leaves the server. Route/method, exception type, sanitised message and
 * stack frames are kept so an error is still actionable.
 */
export function beforeSend(event: ErrorEvent): ErrorEvent {
  const normalizeProse = event.tags?.["privacy.normalized"] === "1";
  const request = event.request;
  const method = typeof request?.method === "string" ? sanitizeText(request.method) : undefined;
  const path = typeof request?.url === "string" ? toPathname(request.url) : undefined;

  delete event.request;
  delete event.user;
  delete event.extra;
  // RequestDataIntegration leaves the raw normalized request (including
  // headers) in sdkProcessingMetadata; do not rely on the envelope builder to
  // remove it later.
  delete event.sdkProcessingMetadata;

  if (event.contexts) {
    delete event.contexts.request;
    delete event.contexts.response;

    const nextjs = event.contexts.nextjs;

    if (nextjs && typeof nextjs === "object") {
      const requestPath = nextjs.request_path;

      if (typeof requestPath === "string") {
        nextjs.request_path = stripQueryAndFragment(requestPath);
      }
    }

    for (const [key, context] of Object.entries(event.contexts)) {
      if (context === undefined) {
        continue;
      }

      event.contexts[key] = sanitizeData(context) as typeof context;
    }
  }

  if (event.breadcrumbs) {
    event.breadcrumbs = sanitizeBreadcrumbs(event.breadcrumbs);
  }

  if (typeof event.message === "string") {
    event.message = normalizeProse ? NORMALIZED : sanitizeText(event.message);
  }

  if (event.logentry) {
    if (typeof event.logentry.message === "string") {
      event.logentry.message = normalizeProse
        ? NORMALIZED
        : sanitizeText(event.logentry.message);
    }

    delete event.logentry.params;
  }

  if (event.exception?.values) {
    for (const exception of event.exception.values) {
      sanitizeException(exception);

      if (normalizeProse) {
        exception.value = NORMALIZED;
      }
    }
  }

  if (event.tags) {
    const sanitizedTags: NonNullable<ErrorEvent["tags"]> = {};

    for (const [key, value] of Object.entries(event.tags)) {
      sanitizedTags[key] = typeof value === "string" ? sanitizeText(value) : value;
    }

    event.tags = sanitizedTags;
  }

  if (method || path) {
    event.tags = { ...(event.tags ?? {}) };

    if (method) {
      event.tags["http.request.method"] = method;
    }

    if (path) {
      event.tags["url.path"] = path;
    }
  }

  return event;
}

/**
 * Every collection category is disabled explicitly. A mistyped key would be
 * silently ignored by the SDK, so the test suite asserts each one.
 */
export const SENTRY_INIT_OPTIONS = {
  tracesSampleRate: 0,
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
    frameContextLines: 0,
  } satisfies ExhaustiveDataCollection,
  beforeSendLog: () => null,
  beforeSend,
} satisfies Omit<NodeOptions, "dsn" | "environment" | "release">;
