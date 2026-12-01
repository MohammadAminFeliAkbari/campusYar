import { jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { editMaintenanceRequest, getMaintenanceRequest } from "@/modules/requests/service";
import { updateRequestSchema } from "@/modules/requests/schemas";

export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => getMaintenanceRequest(await authenticateRequest(request), (await context.params).id));
}

export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => editMaintenanceRequest(await authenticateRequest(request), (await context.params).id, updateRequestSchema.parse(await parseJson(request))));
}
