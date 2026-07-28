import { NextRequest, NextResponse } from "next/server";
import { consumeMagicLink } from "@/server/auth/login";
import {
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/server/auth/session";
import { destinationForUser } from "@/app/login/actions";
import { absoluteUrl } from "@/lib/request-url";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  if (!token) {
    return NextResponse.redirect(absoluteUrl(request, "/login?error=invalid"));
  }
  const result = await consumeMagicLink(token, {
    ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0].trim(),
    userAgent: request.headers.get("user-agent"),
  });
  if (!result.ok) {
    return NextResponse.redirect(absoluteUrl(request, "/login?error=invalid"));
  }
  const destination = await destinationForUser(result.user.id);
  const response = NextResponse.redirect(absoluteUrl(request, destination));
  response.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions());
  return response;
}
