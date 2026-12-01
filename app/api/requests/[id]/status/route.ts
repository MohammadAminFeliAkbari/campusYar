import { jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { updateMaintenanceRequestStatus } from "@/modules/requests/service";
import { updateRequestStatusSchema } from "@/modules/requests/schemas";

export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const { id } = await context.params;
    const input = updateRequestStatusSchema.parse(await parseJson(request));
    return updateMaintenanceRequestStatus(user, id, input);
  });
}
