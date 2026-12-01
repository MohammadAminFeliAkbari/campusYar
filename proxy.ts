import { NextResponse, type NextRequest } from "next/server";

const allowedOrigins = new Set(["http://localhost:3001", "http://127.0.0.1:3001"]);

export function proxy(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || !allowedOrigins.has(origin) || !request.nextUrl.pathname.startsWith("/api/")) return NextResponse.next();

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
