import { NextResponse } from "next/server";
import { checkRateLimit } from "./rateLimit";

export function extractClientKey(request: Request, routeName: string): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const realIp = request.headers.get("x-real-ip");
  const ip =
    forwarded?.split(",")[0]?.trim() || realIp?.trim() || "local-client";
  return `${routeName}:${ip}`;
}

/**
 * Enforces CSRF / same-origin checks on mutating API endpoints:
 * - Requires custom `X-VoiceVault-Request: 1` header (cannot be sent by simple cross-site HTML forms)
 * - If `Origin` header is present, verifies its host matches the request's `Host`
 */
export function verifySameOriginRequest(request: Request): {
  ok: boolean;
  reason?: string;
} {
  const marker = request.headers.get("x-voicevault-request");
  if (marker !== "1") {
    return {
      ok: false,
      reason: "Missing required application request header.",
    };
  }

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const requestHost = (
        request.headers.get("x-forwarded-host") ??
        request.headers.get("host") ??
        new URL(request.url).host
      ).toLowerCase();

      if (requestHost && originHost !== requestHost) {
        return { ok: false, reason: "Cross-origin requests are not allowed." };
      }
    } catch {
      return { ok: false, reason: "Invalid request origin." };
    }
  }

  return { ok: true };
}

export function guardApiMutation(
  request: Request,
  routeName: string
): NextResponse | null {
  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) {
    return NextResponse.json(
      { error: originCheck.reason ?? "Forbidden request." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rl = checkRateLimit(extractClientKey(request, routeName));
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: "Too many processing requests. Please wait a moment and try again.",
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rl.retryAfterSeconds),
        },
      }
    );
  }

  return null;
}

export function safeApiError(status: number, publicMessage: string): NextResponse {
  return NextResponse.json(
    { error: publicMessage },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    }
  );
}
