import { NextRequest, NextResponse } from "next/server";
import { loginWithPassword } from "@/server/auth/login";
import {
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/server/auth/session";
import { destinationForUser } from "@/app/login/actions";
import { absoluteUrl } from "@/lib/request-url";

// Development-only one-click sign-in for the seeded demo accounts, linked from
// the login page. Uses the full production login path (password verification,
// one-session-per-user, audit). Hard 404 outside development builds.
const DEV_PASSWORD = "Welcome1234!!";

export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return new NextResponse(null, { status: 404 });
  }
  const email = request.nextUrl.searchParams.get("email") ?? "";
  const result = await loginWithPassword(email, DEV_PASSWORD, {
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
