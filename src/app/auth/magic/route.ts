import { NextRequest, NextResponse } from "next/server";
import { consumeMagicLink } from "@/server/auth/login";
import { setSessionCookie } from "@/server/auth/session";
import { destinationForUser } from "@/app/login/actions";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  if (!token) {
    return NextResponse.redirect(new URL("/login?error=invalid", request.url));
  }
  const result = await consumeMagicLink(token, {
    ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0].trim(),
    userAgent: request.headers.get("user-agent"),
  });
  if (!result.ok) {
    return NextResponse.redirect(new URL("/login?error=invalid", request.url));
  }
  await setSessionCookie(result.token);
  const destination = await destinationForUser(result.user.id);
  return NextResponse.redirect(new URL(destination, request.url));
}
