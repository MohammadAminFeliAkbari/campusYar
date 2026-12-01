import { ApiError, jsonRoute, parseJson } from "@/lib/server/api";
import { authenticateRequest } from "@/modules/auth/authorization";
import { updateMaintenanceRequestStatus } from "@/modules/requests/service";
import { updateRequestStatusSchema } from "@/modules/requests/schemas";

export function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const { id } = await context.params;
    const input = updateRequestStatusSchema.parse(await parseJson(request));
    const idempotencyKey = request.headers.get("Idempotency-Key") ?? undefined;
    const requestId = request.headers.get("X-Request-ID")?.trim();
    if (idempotencyKey && (!requestId || requestId.length > 200)) throw new ApiError(400, "REQUEST_ID_REQUIRED", "A valid X-Request-ID header is required when Idempotency-Key is provided");
    const result = await updateMaintenanceRequestStatus(user, id, input, idempotencyKey);
    return requestId ? Response.json(result, { headers: { "X-Request-ID": requestId } }) : result;
  });
}
