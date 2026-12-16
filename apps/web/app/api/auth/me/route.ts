import { NextRequest, NextResponse } from "next/server";

import { getCurrentUser, SESSION_COOKIE_NAME } from "@/lib/auth/session";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  const response = NextResponse.json(user);

  if (!user && request.cookies.has(SESSION_COOKIE_NAME)) {
    response.cookies.delete(SESSION_COOKIE_NAME);
  }

  return response;
}
