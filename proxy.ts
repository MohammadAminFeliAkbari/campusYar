import { NextResponse, type NextRequest } from "next/server";

const allowedOrigins = new Set(["http://localhost:3001", "http://127.0.0.1:3001"]);

function isAllowedOrigin(origin: string, request: NextRequest) {
  if (allowedOrigins.has(origin)) return true;

  const configuredOrigins = (process.env.TECHNICIAN_CLIENT_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (configuredOrigins.includes(origin)) return true;

  try {
    const originUrl = new URL(origin);
    // In local development the technician app may be opened via a LAN IP while
    // its API URL still points to localhost. Production origins must be explicit.
    return process.env.NODE_ENV !== "production"
      && originUrl.protocol === request.nextUrl.protocol
      && originUrl.port === "3001";
  } catch {
    return false;
  }
}

export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || !isAllowedOrigin(origin, request) || !request.nextUrl.pathname.startsWith("/api/")) return NextResponse.next();

  const headers = new Headers({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Request-ID, Idempotency-Key",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const response = NextResponse.next();
  headers.forEach((value, key) => response.headers.set(key, value));
  return response;
}

export const config = { matcher: "/api/:path*" };
