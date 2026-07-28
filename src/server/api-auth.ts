import { randomUUID } from "node:crypto";
import { verifyApiKey, type VerifiedApiKey } from "@/server/api-keys";

// REST API v1 plumbing (codex §52): bearer-key auth, permission scopes,
// rate limiting, request IDs, and one consistent error shape:
//   { "error": { "code", "message" }, "requestId": "..." }

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// Token bucket per key, in-process. Fine for a single instance; swap for a
// shared store when the app scales horizontally.
const RATE_LIMIT_PER_MINUTE = 120;
const buckets = new Map<string, { tokens: number; refilledAt: number }>();

function checkRateLimit(keyId: string): void {
  const now = Date.now();
  const bucket = buckets.get(keyId) ?? {
    tokens: RATE_LIMIT_PER_MINUTE,
    refilledAt: now,
  };
  const refill = ((now - bucket.refilledAt) / 60_000) * RATE_LIMIT_PER_MINUTE;
  bucket.tokens = Math.min(RATE_LIMIT_PER_MINUTE, bucket.tokens + refill);
  bucket.refilledAt = now;
  if (bucket.tokens < 1) {
    throw new ApiError(429, "rate_limited", "Rate limit exceeded — try again shortly.");
  }
  bucket.tokens -= 1;
  buckets.set(keyId, bucket);
}

export async function requireApiKey(
  request: Request,
  scope: string,
): Promise<VerifiedApiKey> {
  const header = request.headers.get("authorization") ?? "";
  const raw = header.startsWith("Bearer ")
    ? header.slice(7).trim()
    : (request.headers.get("x-api-key") ?? "").trim();
  if (!raw) {
    throw new ApiError(
      401,
      "missing_key",
      'Provide an API key via "Authorization: Bearer gh_…" or "X-Api-Key".',
    );
  }
  const key = await verifyApiKey(raw);
  if (!key) {
    throw new ApiError(401, "invalid_key", "Unknown or revoked API key.");
  }
  checkRateLimit(key.id);
  if (!key.scopes.includes(scope)) {
    throw new ApiError(
      403,
      "insufficient_scope",
      `This key is missing the "${scope}" scope.`,
    );
  }
  return key;
}

type ApiHandler<T> = (
  request: Request,
  context: T,
  requestId: string,
) => Promise<Response>;

// Wraps a route handler with request-id + consistent error handling.
export function withApi<T>(handler: ApiHandler<T>) {
  return async (request: Request, context: T): Promise<Response> => {
    const requestId = randomUUID();
    try {
      const response = await handler(request, context, requestId);
      response.headers.set("x-request-id", requestId);
      return response;
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 500;
      const code = error instanceof ApiError ? error.code : "internal_error";
      const message =
        error instanceof ApiError
          ? error.message
          : "An unexpected error occurred.";
      if (!(error instanceof ApiError)) {
        console.error(`[api] ${requestId}:`, error);
      }
      return Response.json(
        { error: { code, message }, requestId },
        { status, headers: { "x-request-id": requestId } },
      );
    }
  };
}

export function apiJson(
  data: unknown,
  requestId: string,
  init?: ResponseInit,
): Response {
  return Response.json({ data, requestId }, init);
}

// Cursor pagination: ?limit=50&cursor=<id>. Response carries nextCursor.
export function pageParams(request: Request): { take: number; cursor?: string } {
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const take = Math.min(200, Math.max(1, Number.isFinite(limit) ? limit : 50));
  const cursor = url.searchParams.get("cursor") ?? undefined;
  return { take, cursor };
}
