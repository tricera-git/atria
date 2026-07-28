import type { NextRequest } from "next/server";

// Builds an absolute URL for a redirect that stays on the host the client
// actually requested. Never derive redirect origins from request.url — Next
// reconstructs it from the bind address (localhost), which would bounce
// tenant-subdomain users onto the wrong origin and orphan their cookies.
export function absoluteUrl(request: NextRequest, path: string): URL {
  const proto =
    request.headers.get("x-forwarded-proto") ??
    (process.env.NODE_ENV === "production" ? "https" : "http");
  const host =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    "localhost:3000";
  return new URL(path, `${proto}://${host}`);
}
