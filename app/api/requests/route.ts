import { authenticateRequest } from "@/modules/auth/authorization";
import { createMaintenanceRequest, listMaintenanceRequests } from "@/modules/requests/service";
import { createMaintenanceRequestSchema, requestListQuerySchema } from "@/modules/requests/schemas";
import { ApiError, jsonRoute, parseJson } from "@/lib/server/api";

export function POST(request: Request) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const input = createMaintenanceRequestSchema.parse(await parseJson(request));
    const key = request.headers.get("Idempotency-Key") ?? undefined;
    if (key && !request.headers.get("X-Request-ID")) throw new ApiError(400, "REQUEST_ID_REQUIRED", "X-Request-ID is required when Idempotency-Key is provided");
    const result = await createMaintenanceRequest(user, input, key);
    if (!key) return result;
    return Response.json(result, { status: 201, headers: { "X-Request-ID": request.headers.get("X-Request-ID")! } });
  }, 201);
}

export function GET(request: Request) {
  return jsonRoute(async () => {
    const user = await authenticateRequest(request);
    const filters = requestListQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return listMaintenanceRequests(user, filters);
  });
}
