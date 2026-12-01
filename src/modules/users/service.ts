import "server-only";

import { ApiError } from "@/lib/server/api";
import { invalidateCache } from "@/modules/cache/service";
import { requireRole, type AuthenticatedUser } from "@/modules/auth/authorization";
import { promoteReporterToTechnician } from "./repository";

export async function changeUserRoleToTechnician(supervisor: AuthenticatedUser, userId: string, input: { role: "TECHNICIAN" }) {
  requireRole(supervisor, ["SUPERVISOR"]);
  if (input.role !== "TECHNICIAN") throw new ApiError(400, "INVALID_ROLE", "Only reporter-to-technician promotion is supported");
  const result = await promoteReporterToTechnician(userId);
  if (result.kind === "NOT_FOUND") throw new ApiError(404, "USER_NOT_FOUND", "User was not found");
  if (result.kind === "INVALID_ROLE") {
    throw new ApiError(409, "ROLE_CHANGE_NOT_ALLOWED", `Only reporter accounts can be promoted to technician (current role: ${result.role})`);
  }
  if (result.kind === "PROMOTED") invalidateCache("statistics:");
  return { changed: result.kind === "PROMOTED", user: result.user, technician: result.technician };
}
