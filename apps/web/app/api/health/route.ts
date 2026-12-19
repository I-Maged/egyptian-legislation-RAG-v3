import { NextResponse } from "next/server";

import { ModelConfigError } from "@egyptian-law/core/errors";
import { resolveModelConfig } from "@egyptian-law/rag";

import { SERVICE_UNAVAILABLE_MESSAGE } from "@/lib/model-errors";

// Liveness probe for Docker / load balancers. It intentionally does NOT query
// the database or call Ollama: readiness is signaled by the entrypoint
// finishing `prisma migrate deploy` before node starts accepting traffic. It
// does validate the model provider environment (pure config, no network), so a
// misconfigured deployment fails the probe with 503 instead of reporting ok.
export const runtime = "nodejs";

export async function GET() {
  try {
    resolveModelConfig(process.env);
  } catch (error) {
    if (error instanceof ModelConfigError) {
      return NextResponse.json(
        { status: "error", error: SERVICE_UNAVAILABLE_MESSAGE },
        { status: 503 },
      );
    }

    throw error;
  }

  return NextResponse.json({ status: "ok" });
}
