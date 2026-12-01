import "server-only";

import { jwtVerify } from "jose";
import type { UserRole } from "@/generated/prisma/client";
import { ApiError } from "@/lib/server/api";
import { serverEnv } from "@/lib/server/env";
import { findAuthUser } from "@/modules/users/repository";

const jwtKey = new TextEncoder().encode(serverEnv.JWT_SECRET);

export type AuthenticatedUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  technicianId: string | null;
};

export async function authenticateRequest(request: Request): Promise<AuthenticatedUser> {
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
    ?? request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith("campusyar_session="))?.slice("campusyar_session=".length);
  if (!token) throw new ApiError(401, "UNAUTHENTICATED", "A bearer token is required");

  let subject: string;
  try {
    const verified = await jwtVerify(token, jwtKey, { algorithms: ["HS256"] });
    subject = verified.payload.sub ?? "";
  } catch {
    throw new ApiError(401, "UNAUTHENTICATED", "The bearer token is invalid or expired");
  }

  if (!subject) throw new ApiError(401, "UNAUTHENTICATED", "The bearer token is invalid or expired");
  const user = await findAuthUser(subject);
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "The account for this token no longer exists");

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    technicianId: user.technician?.id ?? null,
  };
}

export function requireRole(user: AuthenticatedUser, allowed: readonly UserRole[]) {
  if (!allowed.includes(user.role)) throw new ApiError(403, "FORBIDDEN", "Your role cannot perform this action");
}
